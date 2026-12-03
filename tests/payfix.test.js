// 2026-12-03 입금 실패·계좌 다시 이체·예약 완료 알림톡 다시 보내기·은행 확인 — 가상 데이터만, 실제 발송 없음
const test = require('node:test');
const assert = require('node:assert');
const { createEnv } = require('./gas-harness.js');
const R = require('../assets/apply-rules.js');

const NOW = '2026-11-15T01:00:00Z';
const HEAD = [null, '날짜', '이름', '지역구', '주소', '무게', '로스', '최종', '금액', '로스금액', null];
const ledger = () => ({ '11월 매입금액': [HEAD, [null, '2026-11-16', '가상A', '마포구', '가상로 1'], [], [null, '2026-11-07', '수거 양(kg)']] });
const READY = { ALIMTALK_ON: '1', SOLAPI_KEY: 'TESTKEY', SOLAPI_SECRET: 'testsecret', SOLAPI_PFID: 'KA01PFTEST', TPL_BOOKED: 'KA01TPBOOK' };
const sub = (name, bank, account) => ({
  action: 'submit', submissionId: 'sub-' + Math.random().toString(36).slice(2, 12), name, phone: '010-1234-5678',
  address: { sido: '서울', sigungu: '마포구', bname: '성산동', roadAddress: '서울 마포구 가상로 9', zonecode: '00000' },
  addressDetail: '101호', date: '2026-11-16', amount: R.AMOUNTS[1], place: R.PLACES[0], entrance: R.ENTRANCE[1],
  bank, account, holder: name, agreeNotice: true, agreePrivacy: true
});
function weigh(env, rid, weight) { env.ledger['11월 매입금액'].rows.find(r => r && String(r[10] || '').includes(rid))[5] = weight; }
const col = (env, h) => env.sheet('예약').rows[0].indexOf(h);
const rowOf = (env, rid) => env.sheet('예약').rows.findIndex(r => r[0] === rid);
// 설치형 편집 트리거에 넘어오는 e.range 흉내 (예약 시트 한 칸)
function editEvent(env, row, c) {
  const sh = env.sheet('예약');
  const sheet = { getName: () => '예약', getLastColumn: () => sh.rows[0].length,
    getRange: (r, cc, nr, nc) => nr ? { getValues: () => [sh.rows[r - 1].slice(cc - 1, cc - 1 + nc)] } : { getValue: () => sh.rows[r - 1][cc - 1] } };
  return { range: { getSheet: () => sheet, getRow: () => row, getLastRow: () => row, getColumn: () => c, getLastColumn: () => c } };
}

test('은행 확인: 번호 모양으로 확실히 아는 은행과 다를 때만 알려 줌', () => {
  assert.deepStrictEqual(R.bankHint('하나은행', '1002-231-643996'), ['우리은행']);
  assert.deepStrictEqual(R.bankHint('카카오뱅크', '100070186164'), ['토스뱅크', '케이뱅크']);
  assert.deepStrictEqual(R.bankHint('신한은행', '3333-01-2345678'), ['카카오뱅크']);
  [['우리은행', '1002231643996'], ['토스뱅크', '100070186164'], ['케이뱅크', '100164797770'], ['카카오뱅크', '3333116424019'],
   ['신한은행', '110324337701'], ['NH농협은행', '3561301336453'], ['KB국민은행', '01670204320299'], ['하나은행', '56191019388807'],
   ['IBK기업은행', '01033030371'], ['우리은행', '01027231910'], ['', '1002231643996'], ['하나은행', '']]
    .forEach(([b, a]) => assert.deepStrictEqual(R.bankHint(b, a), [], b + ' ' + a));
});

test('입금실패 → 계좌 고치고 계좌수정됨 → 다음 이체 파일에 새 계좌로 다시 들어감 (한 번만)', () => {
  const env = createEnv({ now: NOW, ledger: ledger() });
  const a = env.post(sub('가상갑', '하나은행', '1002231643996'));
  weigh(env, a.reservationId, 40);
  assert.strictEqual(env.ctx.makeTransferFile().count, 1);
  const sh = env.sheet('예약'), i = rowOf(env, a.reservationId);
  sh.rows[i][col(env, '지급상태')] = '입금실패';
  assert.strictEqual(env.ctx.makeTransferFile().count, 0);          // 실패 표시만으로는 다시 안 들어감
  sh.rows[i][col(env, '은행')] = '우리은행'; sh.rows[i][col(env, '지급상태')] = '계좌수정됨';
  const r = env.ctx.makeTransferFile();
  assert.strictEqual(r.count, 1); assert.strictEqual(r.total, 10000);
  assert.strictEqual(env.created[1].getSheetByName('업로드용').rows[1][0], '020');   // 우리은행 코드
  assert.strictEqual(sh.rows[i][col(env, '지급상태')], '이체파일생성');
  assert.strictEqual(env.ctx.makeTransferFile().count, 0);
});

test('지급상태를 입금실패로 바꾸면 입금 실패 알림톡 (템플릿 연결 전에는 안 나가고, 메뉴로 나중에 한 번에)', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({}, READY) });
  const a = env.post(sub('가상을', '하나은행', '1002231643996'));
  weigh(env, a.reservationId, 35);
  env.ctx.makeTransferFile();
  const before = env.fetches.length, i = rowOf(env, a.reservationId), c = col(env, '지급상태');
  env.sheet('예약').rows[i][c] = '입금실패';
  env.ctx.onPayStateEdit(editEvent(env, i + 1, c + 1));
  assert.strictEqual(env.fetches.length, before);                      // TPL_PAYFAIL 없음 → 안 보냄
  env.props.TPL_PAYFAIL = 'KA01TPFAIL';
  assert.strictEqual(env.ctx.sendPayFailNotices().sent, 1);
  const m = env.fetches[env.fetches.length - 1].body.messages[0];
  assert.strictEqual(m.kakaoOptions.templateId, 'KA01TPFAIL');
  assert.deepStrictEqual([m.kakaoOptions.variables['#{금액}'], m.kakaoOptions.variables['#{은행}'], m.kakaoOptions.variables['#{계좌끝4자리}']], ['8,750', '하나은행', '3996']);
  assert.strictEqual(env.ctx.sendPayFailNotices().sent, 0);            // 같은 건은 한 번만
  env.ctx.onPayStateEdit(editEvent(env, i + 1, c + 1));
  assert.strictEqual(env.fetches.length, before + 1);
});

test('예약 완료 알림톡 다시 보내기: 같은 예약번호여도 다시 나감, 바뀐 날짜로', () => {
  const env = createEnv({ now: NOW, ledger: ledger(), props: Object.assign({}, READY) });
  const a = env.post(sub('가상병', '신한은행', '110324337701'));
  const n0 = env.fetches.length;                                        // 처음 예약 완료 1번
  env.sheet('예약').rows[rowOf(env, a.reservationId)][col(env, '수거일')] = '2026-11-18';
  assert.strictEqual(env.ctx.alimRebook_(a.reservationId).ok, true);
  assert.strictEqual(env.ctx.alimRebook_(a.reservationId).ok, true);
  assert.strictEqual(env.fetches.length, n0 + 2);
  const m = env.fetches[env.fetches.length - 1].body.messages[0];
  assert.strictEqual(m.kakaoOptions.templateId, 'KA01TPBOOK');
  assert.strictEqual(m.kakaoOptions.variables['#{수거일}'], '11/18(수)');
  const logs = env.sheet('알림톡기록').rows.filter(r => r[2] === a.reservationId).map(r => r[1]);
  assert.deepStrictEqual(logs, ['예약 완료', '예약 완료(다시)', '예약 완료(다시)']);
});
