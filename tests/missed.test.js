// 2026-12-05 수거 못함: 표시(지급상태·장부 메모) → 정산에서 빠짐, 고객 알림톡, 되돌림·날짜 바꾸기 — 가상 데이터만
const test = require('node:test');
const assert = require('node:assert');
const { createEnv } = require('./gas-harness.js');
const R = require('../assets/apply-rules.js');

const NOW = '2026-11-15T01:00:00Z';                 // 한국 11/15 10:00 (신청 시각)
const HEAD = [null, '날짜', '이름', '지역구', '주소', '무게', '로스', '최종', '금액', '로스금액', null];
const ledger = () => ({ '11월 매입금액': [HEAD, [null, '2026-11-16', '가상A', '마포구', '가상로 1'], [], [null, '2026-11-07', '수거 양(kg)']] });
const READY = { ALIMTALK_ON: '1', SOLAPI_KEY: 'TESTKEY', SOLAPI_SECRET: 'testsecret', SOLAPI_PFID: 'KA01PFTEST', DRIVER_KEY: 'GOODKEY123' };
const sub = name => ({
  action: 'submit', submissionId: 'sub-' + Math.random().toString(36).slice(2, 12), name, phone: '010-1234-5678',
  address: { sido: '서울', sigungu: '마포구', bname: '성산동', roadAddress: '서울 마포구 가상로 9', zonecode: '00000' },
  addressDetail: '101호', date: '2026-11-16', amount: R.AMOUNTS[1], place: R.PLACES[0], entrance: R.ENTRANCE[1],
  bank: '신한은행', account: '110324337701', holder: name, agreeNotice: true, agreePrivacy: true
});
const col = (env, h) => env.sheet('예약').rows[0].indexOf(h);
const bk = (env, rid, h) => env.sheet('예약').rows.find(r => r[0] === rid)[col(env, h)] || '';
const lrow = (env, rid) => env.ledger['11월 매입금액'].rows.find(r => r && String(r[10] || '').includes(rid));
const mark = (env, rid, state) => env.post({ action: 'driverMark', key: 'GOODKEY123', date: '2026-11-16', id: rid, name: 'x', state });
// 기사기록 시각을 직접 넣어 '몇 분 전'을 흉내
const setAt = (env, rid, at) => { const rows = env.sheet('기사기록').rows; for (let i = rows.length - 1; i > 0; i--) if (rows[i][1] === rid) { rows[i][4] = at; break; } };
const at = s => new Date(s);
const missedSends = env => env.fetches.filter(f => f.body.messages[0].kakaoOptions.templateId === 'KA01TPMISS');

test('못함 5분 뒤: 지급상태 수거못함 + 장부 메모 표시 + 알림톡, 정산에서 빠짐', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({ TPL_MISSED: 'KA01TPMISS' }, READY) });
  const a = env.post(sub('가상못함')), b = env.post(sub('가상완료'));
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:40:00');
  lrow(env, b.reservationId)[5] = 30;
  // 2분 뒤엔 아직 (잘못 누른 것 되돌릴 시간)
  assert.strictEqual(env.ctx.processMissed_(at('2026-11-16T13:42:00Z')), 0);
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '');
  assert.strictEqual(env.ctx.processMissed_(at('2026-11-16T13:46:00Z')), 1);
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '수거못함');
  assert.match(String(lrow(env, a.reservationId)[10]), /^\[수거 못함 11\/16\] /);
  const m = missedSends(env);
  assert.strictEqual(m.length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(m[0].body.messages[0].kakaoOptions.variables)), { '#{이름}': '가상못함', '#{수거일}': '11/16(월)', '#{예약번호}': env.ctx.shortRid_(a.reservationId) });
  assert.strictEqual(env.ctx.processMissed_(at('2026-11-16T13:51:00Z')), 0);   // 한 번만
  assert.strictEqual(missedSends(env).length, 1);
  const p = env.ctx.settlePreview_([]);
  assert.ok(!p.rows.some(r => r['이름'] === '가상못함'), '정산 미리보기에 안 나옴');
  assert.strictEqual(env.ctx.makeTransferFile().count, 1);                       // 완료 고객만
});

test('못함 누르고 5분 안에 되돌리면 아무것도 안 함, 표시 뒤 완료 누르면 표시 지움', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({ TPL_MISSED: 'KA01TPMISS' }, READY) });
  const a = env.post(sub('가상되돌림'));
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:40:00');
  mark(env, a.reservationId, ''); setAt(env, a.reservationId, '2026-11-16 22:41:00');
  assert.strictEqual(env.ctx.processMissed_(at('2026-11-16T14:00:00Z')), 0);
  assert.strictEqual(missedSends(env).length, 0);
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:50:00');
  env.ctx.processMissed_(at('2026-11-16T14:00:00Z'));
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '수거못함');
  mark(env, a.reservationId, '완료');
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '');
  assert.doesNotMatch(String(lrow(env, a.reservationId)[10]), /수거 못함/);
});

test('템플릿 연결 전·12시간 지난 건은 표시만, 나중에 대기 목록으로', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({}, READY) });
  const a = env.post(sub('가상대기'));
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:40:00');
  env.ctx.processMissed_(at('2026-11-17T12:00:00Z'));
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '수거못함');
  assert.strictEqual(missedSends(env).length, 0);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(env.ctx.missedPending_().map(x => x.name))), ['가상대기']);
  env.props.TPL_MISSED = 'KA01TPMISS';
  assert.strictEqual(env.ctx.alimMissed_(a.reservationId).ok, true);
  assert.strictEqual(missedSends(env).length, 1);
});

test('날짜 바꾸기: 수거못함 지우고 메모 끝에 남김 → 새 날짜에 또 못함이면 또 알림톡', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({ TPL_MISSED: 'KA01TPMISS' }, READY) });
  const a = env.post(sub('가상재예약'));
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:40:00');
  env.ctx.processMissed_(at('2026-11-16T14:00:00Z'));
  const r = env.ctx.moveReservation(a.reservationId, '11/18');
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '');
  const memo = String(lrow(env, a.reservationId)[10]);
  assert.doesNotMatch(memo, /^\[수거 못함/); assert.match(memo, / \/ 11\/16 수거 못함 \/ 날짜변경 11\/16→11\/18$/);
  env.post({ action: 'driverMark', key: 'GOODKEY123', date: '2026-11-18', id: a.reservationId, name: 'x', state: '못함' });
  setAt(env, a.reservationId, '2026-11-18 22:40:00');
  env.ctx.processMissed_(at('2026-11-18T14:00:00Z'));
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '수거못함');
  assert.strictEqual(missedSends(env).length, 2);
});

test('표시된 뒤 완료로 바뀌면 5분 동기화 때도 표시를 지움 (기사님 화면이 옛 버전이어도)', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({}, READY) });
  const a = env.post(sub('가상늦은완료'));
  mark(env, a.reservationId, '못함'); setAt(env, a.reservationId, '2026-11-16 22:40:00');
  env.ctx.processMissed_(at('2026-11-16T14:00:00Z'));
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '수거못함');
  env.sheet('기사기록').rows.push(['2026-11-16', a.reservationId, 'x', '완료', '2026-11-16 23:30:00', '']);   // 화면이 표시 지우기 없이 기록만
  env.ctx.processMissed_(at('2026-11-16T14:40:00Z'));
  assert.strictEqual(bk(env, a.reservationId, '지급상태'), '');
  assert.doesNotMatch(String(lrow(env, a.reservationId)[10]), /수거 못함/);
});
