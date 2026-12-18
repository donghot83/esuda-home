/**
 * 입금 실패 · 계좌 다시 받기 · 예약 완료 알림톡 다시 보내기 (2026-12-03 대표 요청)
 *
 * 입금 실패
 *   1) 은행에서 '타불능'(입금 실패)을 보면 예약 시트 그 줄의 '지급상태' 칸을 '입금실패'로 바꾼다 (드롭다운).
 *   2) 바로 고객에게 '입금 실패' 알림톡 (TPL_PAYFAIL) — [채팅 문의] 버튼으로 고객이 카카오채널에 계좌를 보내 줌
 *      템플릿 승인 전이면 안 나감 → 승인 후 메뉴 「입금 실패 알림톡 보내기」로 밀린 것 한 번에.
 *   3) 고객이 보낸 계좌로 은행·계좌번호·예금주 칸을 고치고 '지급상태'를 '계좌수정됨'으로 →
 *      다음 「신한 다건이체 파일 만들기」 때 자동으로 다시 들어감.
 *   2026-12-03 대표 결정: 이체 실패는 드물어서 간단하게 (계좌 입력 화면·은행 엑셀 대조는 안 만듦)
 *
 * 설치(한 번): 편집기에서 setupPayFix 실행 — '지급상태' 드롭다운 + 칸을 바꿀 때 알림톡 보내는 트리거
 */

var PAYFAIL = '입금실패', PAYFIXED = '계좌수정됨';
var PAY_STATES_ = ['이체파일생성', '입금완료', PAYFAIL, PAYFIXED, '무상수거', '무상수거(고객 희망)', '따로이체(카톡)'];

function setupPayFix() {
  var sh = sheet_(SHEET_BOOK, BOOK_HEADERS), hdr = ensureTransferHeaders_(sh);
  var c = hdr.indexOf('지급상태') + 1;
  sh.getRange(2, c, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(PAY_STATES_, true).setAllowInvalid(true).build());
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'onPayStateEdit') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onPayStateEdit').forSpreadsheet(ss_()).onEdit().create();
  return 'ok';
}

/** 설치형 편집 트리거: 예약 시트 '지급상태'를 '입금실패'로 바꾸면 그 줄 고객에게 입금 실패 알림톡 */
function onPayStateEdit(e) {
  try {
    var r = e && e.range;
    if (!r || r.getSheet().getName() !== SHEET_BOOK || r.getRow() < 2) return;
    var hdr = r.getSheet().getRange(1, 1, 1, r.getSheet().getLastColumn()).getValues()[0], c = hdr.indexOf('지급상태') + 1;
    if (c < 1 || c < r.getColumn() || c > r.getLastColumn()) return;
    for (var row = r.getRow(); row <= r.getLastRow(); row++) {
      if (String(r.getSheet().getRange(row, c).getValue()).trim() !== PAYFAIL) continue;
      var rid = String(r.getSheet().getRange(row, hdr.indexOf('예약번호') + 1).getValue());
      if (/^ESD-/.test(rid)) alimPayFail_(rid);
    }
  } catch (err) { logError_('입금실패 알림톡', err); }
}

/** 입금 실패 알림톡 1건 — 예약 시트 줄에서 은행·계좌, 장부에서 금액 */
function alimPayFail_(rid) {
  var r = bookRowByRid_(rid);
  if (!r) return { ok: false, skipped: 'no_booking' };
  var amount = '';
  try { var lr = ledgerRowFor_(null, r.date('수거일'), rid), pa = lr && payAmount_(lr, transferUnitPrice_()); if (pa && pa.ok && pa.amount > 0) amount = Number(pa.amount).toLocaleString('ko-KR'); } catch (e) {}
  return sendAlimtalk_('payFail', rid, r.get('연락처'), {
    '#{이름}': r.get('이름'), '#{수거일}': R_dateLabel_(r.date('수거일')), '#{금액}': amount || '-',
    '#{은행}': r.get('은행') || '-', '#{계좌끝4자리}': r.get('계좌번호').replace(/[^0-9]/g, '').slice(-4) || '-'
  });
}

/** 지급상태가 '입금실패'인데 입금 실패 알림톡을 아직 못 보낸 줄 전부 (템플릿 승인 뒤 한 번에) */
function sendPayFailNotices() {
  var b = bookData_(), out = { sent: 0, skipped: 0, failed: 0, notReady: 0 };
  for (var i = 1; i < b.data.length; i++) {
    if (String(b.data[i][b.col('지급상태')]).trim() !== PAYFAIL) continue;
    var r = alimPayFail_(String(b.data[i][b.col('예약번호')]));
    if (r.ok && !r.skipped) out.sent++; else if (r.skipped === 'not_ready' || r.skipped === 'off') out.notReady++; else if (r.ok || r.skipped) out.skipped++; else out.failed++;
  }
  return out;
}
function menuPayFail_() {
  var ui = SpreadsheetApp.getUi(), r = sendPayFailNotices();
  ui.alert('입금 실패 알림톡\n\n보냄 ' + r.sent + '건 / 이미 보냄 ' + r.skipped + '건 / 실패 ' + r.failed + '건' +
    (r.notReady ? '\n\n' + r.notReady + '건은 입금 실패 템플릿이 아직 연결되지 않아 못 보냈어요 (카카오 검수 후 스크립트 속성 TPL_PAYFAIL).' : ''));
}

/** 예약 완료 알림톡 다시 보내기 (날짜를 옮긴 고객 등) — 같은 예약에 여러 번 보낼 수 있음 */
function alimRebook_(rid) {
  var r = bookRowByRid_(rid);
  if (!r || r.get('확정상태') !== '확정') return { ok: false, skipped: 'no_booking' };
  var vars = { '#{이름}': r.get('이름'), '#{예약번호}': shortRid_(rid), '#{수거일}': R_dateLabel_(r.date('수거일')),
    '#{주소}': ((r.get('도로명주소') || r.get('지번주소')) + ' ' + r.get('상세주소')).trim() };
  return sendAlimtalk_(bookedKind_('rebook', vars, r.get('시도'), r.get('시군구')), rid, r.get('연락처'), vars);
}
function menuRebook_() {
  var ui = SpreadsheetApp.getUi();
  var p = ui.prompt('예약 완료 알림톡 다시 보내기', '예약번호(예: 1130-5436) 또는 날짜와 장부 번호(예: 12/4 3)를 넣어 주세요.\n신청페이지 예약만 보낼 수 있어요 (연락처가 있는 예약).', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  var input = p.getResponseText().trim(), q = parseCancelInput_(input);
  if (!q) { ui.alert('예약번호 또는 "12/4 3" 처럼 넣어 주세요.'); return; }
  var rid = q.rid || '';
  if (!rid) { var f = ledgerFindEntry_(q); rid = f && f.rid || ''; }
  var r = rid && bookRowByRid_(rid);
  if (!r) { ui.alert('예약 시트에서 그 예약을 못 찾았어요.'); return; }
  var who = R_dateLabel_(r.date('수거일')) + ' ' + r.get('이름') + ' (' + shortRid_(rid) + ')';
  if (ui.alert('예약 완료 알림톡 다시 보내기', who + '\n이 날짜로 예약 완료 알림톡을 보낼까요?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var res = alimRebook_(rid);
  ui.alert(res.ok && !res.skipped ? '보냈어요.' : res.skipped === 'no_phone' ? '연락처가 없어 못 보냈어요.' : res.skipped ? '못 보냈어요 (' + res.skipped + ').' : '보내지 못했어요. 「알림톡기록」 탭을 확인해 주세요.');
}
