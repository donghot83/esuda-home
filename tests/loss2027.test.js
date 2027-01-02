// 2027-01-02 대표 결정: 2027년 수거분부터 로스 차감 kg당 300원 (2026년 수거분은 200원) — 가상 데이터만
const test = require('node:test');
const assert = require('node:assert');
const { createEnv } = require('./gas-harness.js');
const R = require('../assets/apply-rules.js');

const NOW = '2027-01-02T01:00:00Z';
const HEAD = [null, '날짜', '이름', '지역구', '주소', '무게', '무상제외', '로스', '최종', '금액', '로스금액', '메모'];
const sub = (name, date) => ({
  action: 'submit', submissionId: 'sub-' + Math.random().toString(36).slice(2, 12),
  name, phone: '010-0000-0000',
  address: { sido: '서울', sigungu: '마포구', bname: '성산동', roadAddress: '서울 마포구 가상로 9', zonecode: '00000' },
  addressDetail: '101호', date, amount: R.AMOUNTS[1], place: R.PLACES[0], entrance: R.ENTRANCE[1],
  bank: '신한은행', account: '0110123456789', holder: name, agreeNotice: true, agreePrivacy: true
});
const mk = () => createEnv({ now: NOW, ledger: { '27년 1월 매입금액': [HEAD], '12월 매입금액': [HEAD] }, props: { LEDGER_ID_2027: 'LEDGER' } });

test('로스 단가: 2026년 수거일 200원, 2027-01-01부터 300원', () => {
  const env = mk();
  assert.strictEqual(env.ctx.lossUnitPrice_('2026-12-31'), 200);
  assert.strictEqual(env.ctx.lossUnitPrice_('2027-01-01'), 300);
  assert.strictEqual(env.ctx.lossUnitPrice_('2027-02-15'), 300);
  assert.strictEqual(env.ctx.lossUnitPrice_(), 300);   // 날짜 모르면 오늘(2027)
});

test('2027년 예약이 장부에 들어갈 때 금액·로스금액 수식이 300원으로', () => {
  const env = mk();
  const a = env.post(sub('가상이칠', '2027-01-04'));
  assert.ok(a.ok, JSON.stringify(a));
  const sh = env.ledger['27년 1월 매입금액'];
  const i = sh.rows.findIndex(r => r && String(r[11] || '').includes(a.reservationId)), row = i + 1;
  const f = sh.rows[i].f || {};
  assert.match(f[10], new RegExp('\\*250-N\\(H' + row + '\\)\\*300,"무상수거"'));
  assert.strictEqual(f[11], '=IF(N(H' + row + ')=0,"",H' + row + '*300)');
});

test('이체 금액: 2027년 수거분은 로스 kg당 300원 공제', () => {
  const env = mk();
  const a = env.post(sub('가상로스', '2027-01-04'));
  const sh = env.ledger['27년 1월 매입금액'];
  const row = sh.rows.find(r => r && String(r[11] || '').includes(a.reservationId));
  const lr = { date: '2027-01-04', weight: 20, excl: '', loss: 1, amount: '' };
  assert.strictEqual(env.ctx.payAmount_(lr, 250).amount, 19 * 250 - 300);
  assert.strictEqual(env.ctx.payAmount_(Object.assign({}, lr, { date: '2026-12-31' }), 250).amount, 19 * 250 - 200);
  assert.ok(row);
});

test('fixLossPrice2027: 200원으로 들어간 2027년 줄 수식만 300원으로 다시 씀 (직원 숫자·2026년 줄은 그대로)', () => {
  const env = mk();
  const a = env.post(sub('가상옛수식', '2027-01-04'));
  const sh = env.ledger['27년 1월 매입금액'];
  const i = sh.rows.findIndex(r => r && String(r[11] || '').includes(a.reservationId)), row = i + 1;
  sh.rows[i].f[10] = '=IF(F' + row + '="","",IF(I' + row + '>=15,I' + row + '*250-N(H' + row + ')*200,"무상수거"))';
  sh.rows[i].f[11] = '=IF(N(H' + row + ')=0,"",H' + row + '*200)';
  assert.strictEqual(env.ctx.fixLossPrice2027(), 1);
  assert.match(sh.rows[i].f[10], /\*300,"무상수거"/);
  assert.strictEqual(sh.rows[i].f[11], '=IF(N(H' + row + ')=0,"",H' + row + '*300)');
  assert.strictEqual(env.ctx.fixLossPrice2027(), 0);   // 두 번 돌려도 그대로
});
