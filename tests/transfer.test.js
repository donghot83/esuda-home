// 신한 다건이체 파일 만들기(Transfer.gs) 테스트 — 가상 데이터만
const test = require('node:test');
const assert = require('node:assert');
const { createEnv } = require('./gas-harness.js');
const R = require('../assets/apply-rules.js');

const NOW = '2026-11-15T01:00:00Z';
const HEAD = [null, '날짜', '이름', '지역구', '주소', '무게', '로스', '최종', '금액', '로스금액', null];
const ledger = () => ({ '11월 매입금액': [HEAD, [null, '2026-11-16', '가상A', '마포구', '가상로 1'], [], [null, '2026-11-07', '수거 양(kg)']] });

const sub = (name, bank, account, over = {}) => Object.assign({
  action: 'submit', submissionId: 'sub-' + Math.random().toString(36).slice(2, 12),
  name, phone: '010-0000-0000',
  address: { sido: '서울', sigungu: '마포구', bname: '성산동', roadAddress: '서울 마포구 가상로 9', zonecode: '00000' },
  addressDetail: '101호', date: '2026-11-16', amount: R.AMOUNTS[1], place: R.PLACES[0], entrance: R.ENTRANCE[1],
  bank, account, holder: name, agreeNotice: true, agreePrivacy: true
}, over);

// 장부에서 예약번호 줄에 무게(F)·금액(I) 적기 = 직원이 수거 후 입력한 상황
function weigh(env, rid, weight, amount) {
  const sh = env.ledger['11월 매입금액'];
  const row = sh.rows.find(r => r && String(r[10] || '').includes(rid));
  row[5] = weight; if (amount !== undefined) row[8] = amount;
}

test('무게가 적힌 예약만 이체 파일에: 은행코드·계좌(숫자만, 앞 0 보존)·금액, 15kg 미만은 무상수거, 무게 없으면 확인 필요', () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상갑', '신한은행', '0110-123-456789'));
  const b = env.post(sub('가상을', '카카오뱅크', '3333-01-2345678'));
  const c = env.post(sub('가상병', 'KB국민은행', '000000000000'));
  const d = env.post(sub('가상정', '토스뱅크', '1000-0000-0000'));
  weigh(env, a.reservationId, 40);              // 장부 금액 비어 있음 → 40×250 = 10,000 계산
  weigh(env, b.reservationId, 30, 7250);         // 장부 금액(I열) 그대로 7,250
  weigh(env, c.reservationId, 12);               // 15kg 미만 → 무상수거
  // d 는 무게 없음 — 수거일(11/16)이 아직 안 와서 '확인 필요'로 띄우지 않음
  const r = env.ctx.makeTransferFile();
  assert.strictEqual(r.count, 2); assert.strictEqual(r.total, 17250); assert.strictEqual(r.free, 1);
  assert.strictEqual(JSON.stringify(r.skipped.map(s => s.이유)), JSON.stringify([]));
  const out = env.created[0];
  assert.match(out.name, /^\[신한 다건이체\] /);
  const up = out.getSheetByName('업로드용').rows;
  assert.deepEqual(JSON.parse(JSON.stringify(up[0])), ['입금은행', '입금계좌', '고객관리성명', '입금액', '출금통장표시', '입금통장표시']);
  assert.deepEqual(JSON.parse(JSON.stringify(up[1])), ['088', '0110123456789', '가상갑', '10000', '가상갑', '헌옷수거이수다']);
  assert.deepEqual(JSON.parse(JSON.stringify(up[2])), ['090', '3333012345678', '가상을', '7250', '가상을', '헌옷수거이수다']);
  const book = env.sheet('예약').rows, h = book[0];
  const st = n => book.find(x => x[h.indexOf('이름')] === n)[h.indexOf('지급상태')];
  assert.strictEqual(st('가상갑'), '이체파일생성'); assert.strictEqual(st('가상병'), '무상수거'); assert.ok(!st('가상정'));
});

test('같은 예약은 두 번 들어가지 않음 / 송금 후 입금완료 표시', () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상갑', '신한은행', '0110123456789'));
  weigh(env, a.reservationId, 20);
  const r1 = env.ctx.makeTransferFile();
  assert.strictEqual(r1.count, 1);
  const r2 = env.ctx.makeTransferFile();
  assert.strictEqual(r2.count, 0); assert.strictEqual(env.created.length, 1); // 새 파일 안 만듦
  const p = env.ctx.markTransferPaid(env.created[0].name);
  assert.strictEqual(p.updated, 1);
  const book = env.sheet('예약').rows, h = book[0];
  assert.strictEqual(book[1][h.indexOf('지급상태')], '입금완료');
  assert.match(String(book[1][h.indexOf('입금완료일')]), /^\d{4}-\d{2}-\d{2}$/);
});

test('미리보기(dryRun)는 파일·표시를 만들지 않음', () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상갑', '신한은행', '0110123456789'));
  weigh(env, a.reservationId, 40);
  const r = env.ctx.makeTransferFile({ dryRun: true });
  assert.strictEqual(r.count, 1); assert.strictEqual(env.created.length, 0);
  const book = env.sheet('예약').rows, h = book[0];
  assert.ok(!book[1][h.indexOf('지급상태')]);
});

test('2026-11-16: 신청페이지 예약이 장부에 들어갈 때 최종·금액·로스금액 수식이 같이 들어감', () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상수식', '신한은행', '0110123456789'));
  const sh = env.ledger['11월 매입금액'];
  const i = sh.rows.findIndex(r => r && String(r[10] || '').includes(a.reservationId)), row = i + 1;
  const f = sh.rows[i].f || {};
  assert.strictEqual(f[8], '=IF(F' + row + '="","",F' + row + '-N(G' + row + '))');
  assert.strictEqual(f[9], '=IF(F' + row + '="","",IF(H' + row + '>=15,H' + row + '*250-N(G' + row + ')*200,"무상수거"))');
  assert.strictEqual(f[10], '=IF(N(G' + row + ')=0,"",G' + row + '*200)');
  // 이미 수식이 있으니 채우기는 0곳
  assert.strictEqual(env.ctx.fillLedgerCalc(), 0);
  // 수식이 없는 신청페이지 줄(예전 줄)은 채움, 직원 줄은 안 건드림
  delete sh.rows[i].f;
  assert.strictEqual(env.ctx.fillLedgerCalc(), 1);
  assert.ok(sh.rows[i].f[9]);
  assert.ok(!(sh.rows[1].f));
});

test("2026-11-16: 이체 금액 = (무게-로스)×250 - 로스×200, 장부가 '무상수거'면 0", () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상로스', '신한은행', '0110123456789'));
  const b = env.post(sub('가상무상', '카카오뱅크', '3333012345678'));
  const sh = env.ledger['11월 매입금액'];
  const ra = sh.rows.find(r => r && String(r[10] || '').includes(a.reservationId));
  const rb = sh.rows.find(r => r && String(r[10] || '').includes(b.reservationId));
  ra[5] = 20; ra[6] = 1;               // 최종 19kg → 19×250 - 1×200 = 4,550
  rb[5] = 20.5; rb[6] = 6.5; rb[8] = '무상수거'; // 장부가 무상수거
  const r = env.ctx.makeTransferFile();
  assert.strictEqual(r.count, 1); assert.strictEqual(r.total, 4550); assert.strictEqual(r.free, 1);
});

test('2026-12-28 속도: 정산 미리보기·이체 파일은 시트를 고객 수만큼 다시 읽지 않음 / 알림톡은 고객마다 한 번', () => {
  const READY = { ALIMTALK_ON: '1', SOLAPI_KEY: 'TESTKEY', SOLAPI_SECRET: 'testsecret', SOLAPI_PFID: 'KA01PFTEST', SOLAPI_FROM: '01000000000',
    TPL_BOOKED: 'KA01TPBOOK', TPL_PAID: 'KA01TPPAID', TPL_FREE: 'KA01TPFREE', ALIM_CC: '01099990000' };
  const env = createEnv({ now: NOW, ledger: ledger(), props: READY });
  const ids = [];
  for (let k = 0; k < 12; k++) ids.push(env.post(sub('가상' + k, '신한은행', '01101234567' + (10 + k), { phone: '010-0000-00' + (10 + k) })).reservationId);
  ids.forEach((id, k) => weigh(env, id, k < 3 ? 10 : 20 + k));   // 3명 무상(15kg 미만), 9명 이체
  let reads = 0;
  const wrap = s => { const o = s.getDataRange.bind(s); s.getDataRange = () => { reads++; return o(); }; };
  Object.values(env.sheets).forEach(wrap); Object.values(env.ledger).forEach(wrap);
  const p = env.ctx.settlePreview_([]);
  assert.strictEqual(p.count, 9); assert.strictEqual(p.free, 3); assert.strictEqual(p.rows.length, 12);
  assert.ok(reads <= 6, '미리보기 읽기 ' + reads + '번');
  reads = 0; const before = env.fetches.length;
  const r = env.ctx.makeTransferFile({});
  assert.strictEqual(r.count, 9); assert.strictEqual(r.free, 3);
  assert.ok(reads <= 6, '이체 파일 읽기 ' + reads + '번');
  const sent = env.fetches.slice(before).map(f => f.body.messages[0].to);
  assert.strictEqual(sent.filter(t => t !== '01099990000').length, 12);   // 고객 12명 한 번씩 (참관 번호 제외)
  assert.strictEqual(new Set(sent.filter(t => t !== '01099990000')).size, 12);
  // 다시 실행해도 아무것도 안 감 (기억본은 실행 끝나면 버림 → 새로 읽어 중복 검사)
  const again = env.fetches.length; env.ctx.makeTransferFile({});
  assert.strictEqual(env.fetches.length, again);
});
