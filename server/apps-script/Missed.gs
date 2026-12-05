/**
 * 수거 못함 처리 (2026-12-05 대표 결정)
 *
 * 기사님 화면에서 [수거 못함]을 누르고 5분이 지나도 그대로면 (잘못 누른 것 되돌릴 시간)
 *   1) 예약 시트 '지급상태' = '수거못함' → 정산(다건이체 파일·정산 미리보기)에서 조용히 빠짐
 *   2) 장부 그 줄 메모 앞에 "[수거 못함 MM/DD]"
 *   3) 고객에게 '수거 못함' 알림톡 (TPL_MISSED, [카카오채널 문의] 버튼) — 못함 누른 지 12시간 안일 때만 자동
 *      템플릿 승인 전·오래된 건은 메뉴 「수거 못함 알림톡 보내기」로 확인하고 보냄
 * 기사님이 나중에 [수거 완료]를 누르거나 되돌리면 1)·2) 표시를 지움 (이미 간 알림톡은 못 돌림).
 * 「예약 날짜 바꾸기」로 다른 날로 옮기면 표시를 지우고 메모 끝에 "MM/DD 수거 못함"으로 남김 → 새 날짜엔 정상 정산.
 * 신청페이지 예약(ESD-…)만 — 카톡 예약은 연락처가 없어 대상 아님.
 */

var MISSED = '수거못함';
var MISSED_WAIT_MIN = 5, MISSED_ALIM_HOURS = 12;
var MISSED_MEMO_RE_ = /^\[수거 못함 [^\]]*\]\s*/;

function missedStamp_(ymd) { return ymd.slice(5).replace('-', '/'); }

/** 예약 시트에서 예약번호 줄 번호(1부터)와 칸 위치 */
function missedBookRow_(rid) {
  var b = bookData_(), hdr = ensureTransferHeaders_(b.sh), data = b.sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) if (String(data[i][hdr.indexOf('예약번호')]) === rid)
    return { sh: b.sh, row: i + 1, v: data[i], c: function (h) { return hdr.indexOf(h); } };
  return null;
}

/** 표시하기: 지급상태 '수거못함' + 장부 메모 앞 [수거 못함 MM/DD]. 반환 true = 새로 표시함 */
function markMissed_(rid, date) {
  var b = missedBookRow_(rid);
  if (!b || String(b.v[b.c('확정상태')]) !== '확정' || fmtDate_(b.v[b.c('수거일')]) !== date) return false;
  if (String(b.v[b.c('지급상태')] || '')) return false;   // 이미 수거못함이거나 정산된 줄
  b.sh.getRange(b.row, b.c('지급상태') + 1).setValue(MISSED);
  try {
    var f = ledgerFind_(date, rid);
    if (f && !String(f.weight == null ? '' : f.weight).trim()) {
      var mc = ledgerCols_(f.sheet, f.values).memo, memo = String(f.values[f.row - 1][mc - 1] || '');
      if (!MISSED_MEMO_RE_.test(memo)) f.sheet.getRange(f.row, mc).setValue('[수거 못함 ' + missedStamp_(date) + '] ' + memo);
    }
  } catch (e) { logError_('수거 못함 장부 표시', e); }
  driverCacheClear_(date);
  return true;
}

/** 표시 지우기 (기사님이 완료·되돌림) */
function unmarkMissed_(rid, date) {
  if (!/^ESD-/.test(rid)) return false;
  var b = missedBookRow_(rid);
  if (!b || String(b.v[b.c('지급상태')]) !== MISSED) return false;
  b.sh.getRange(b.row, b.c('지급상태') + 1).setValue('');
  try {
    var f = ledgerFind_(date || fmtDate_(b.v[b.c('수거일')]), rid);
    if (f) {
      var mc = ledgerCols_(f.sheet, f.values).memo, memo = String(f.values[f.row - 1][mc - 1] || '');
      if (MISSED_MEMO_RE_.test(memo)) f.sheet.getRange(f.row, mc).setValue(memo.replace(MISSED_MEMO_RE_, ''));
    }
  } catch (e) { logError_('수거 못함 표시 지우기', e); }
  return true;
}

/** 날짜 바꾸기용: 메모 앞 [수거 못함 MM/DD] → 끝에 ' / MM/DD 수거 못함' */
function missedMemoForMove_(memo) {
  memo = String(memo || '');
  var m = /^\[수거 못함 ([^\]]*)\]\s*/.exec(memo);
  return m ? memo.slice(m[0].length) + ' / ' + m[1] + ' 수거 못함' : memo;
}
function clearMissedState_(rid) {
  var b = rid && missedBookRow_(rid);
  if (b && String(b.v[b.c('지급상태')]) === MISSED) b.sh.getRange(b.row, b.c('지급상태') + 1).setValue('');
}

/** 이 예약에 그 수거일 이후 '수거 못함' 알림톡이 이미 갔나 */
function missedAlimSent_(rid, date) {
  var sh = ss_().getSheetByName(SHEET_ALIM);
  if (!sh) return false;
  return sh.getDataRange().getValues().some(function (r) {
    var at = r[0] instanceof Date || (r[0] && typeof r[0].getTime === 'function') ? Utilities.formatDate(r[0], 'Asia/Seoul', 'yyyy-MM-dd') : String(r[0]).slice(0, 10);
    return at >= date && String(r[1]) === ALIM_KINDS.missed.label && String(r[2]) === rid && /^성공/.test(String(r[4]));
  });
}

/** 수거 못함 알림톡 1건 */
function alimMissed_(rid) {
  var r = bookRowByRid_(rid);
  if (!r || r.get('확정상태') !== '확정') return { ok: false, skipped: 'no_booking' };
  var date = r.date('수거일');
  if (missedAlimSent_(rid, date)) return { ok: true, skipped: 'already' };
  return sendAlimtalk_('missed', rid, r.get('연락처'), { '#{이름}': r.get('이름'), '#{수거일}': R_dateLabel_(date), '#{예약번호}': shortRid_(rid) });
}

/** 5분 동기화 때: 못함 누른 지 5분 지난 것 표시 + (12시간 안이면) 알림톡 */
function processMissed_(now) {
  var sh = ss_().getSheetByName(SHEET_DRIVER);
  if (!sh) return 0;
  var fmt = function (ms) { return Utilities.formatDate(new Date(ms), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'); };
  var cut = fmt(now.getTime() - MISSED_WAIT_MIN * 60000), fresh = fmt(now.getTime() - MISSED_ALIM_HOURS * 3600000);
  var since = Utilities.formatDate(new Date(now.getTime() - 2 * 864e5), 'Asia/Seoul', 'yyyy-MM-dd');
  var last = {};
  sh.getDataRange().getValues().slice(1).forEach(function (r) {
    var d = fmtDate_(r[0]); if (d < since) return;
    last[String(r[1])] = { date: d, state: String(r[3]), at: missedAt_(r[4]) };
  });
  // 웹 앱(기사님 화면) 배포 버전과 상관없이: 표시된 뒤 완료·되돌림으로 바뀐 것은 여기서 표시를 지움
  var b = bookData_(), marked = {};
  for (var i = 1; i < b.data.length; i++) if (String(b.data[i][b.col('지급상태')]) === MISSED) marked[String(b.data[i][b.col('예약번호')])] = fmtDate_(b.data[i][b.col('수거일')]);
  var n = 0;
  Object.keys(last).forEach(function (id) {
    var x = last[id];
    if (x.state !== '못함') { if (marked[id] === x.date) { try { unmarkMissed_(id, x.date); } catch (e) { logError_('수거 못함 표시 지우기', e); } } return; }
    if (x.at > cut || !/^ESD-\d{6}-[A-Z0-9]{4}$/.test(id) || id in marked) return;
    try {
      if (!markMissed_(id, x.date)) return;
      n++;
      if (x.at >= fresh) alimMissed_(id);
    } catch (e) { logError_('수거 못함 처리', e); }
  });
  return n;
}
/** 기사기록 시각 칸 → 'yyyy-MM-dd HH:mm:ss' (시트가 날짜로 바꿔 저장한 경우·'2026-12-04 1:09:15'처럼 한 자리 시 모두) */
function missedAt_(v) {
  if (v instanceof Date || (v && typeof v.getTime === 'function')) return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  var m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2}):(\d{2})/.exec(String(v || ''));
  return m ? m[1] + ' ' + ('0' + m[2]).slice(-2) + ':' + m[3] + ':' + m[4] : String(v || '');
}

/** 지급상태 '수거못함'인데 그 뒤로 수거 못함 알림톡이 안 간 예약들 */
function missedPending_() {
  var b = bookData_(), out = [];
  for (var i = 1; i < b.data.length; i++) {
    var row = b.data[i], rid = String(row[b.col('예약번호')]), date = fmtDate_(row[b.col('수거일')]);
    if (String(row[b.col('지급상태')]) !== MISSED || String(row[b.col('확정상태')]) !== '확정' || missedAlimSent_(rid, date)) continue;
    out.push({ rid: rid, date: date, name: String(row[b.col('이름')]) });
  }
  return out;
}
function menuMissed_() {
  var ui = SpreadsheetApp.getUi(), list = missedPending_();
  if (!list.length) { ui.alert('보낼 수거 못함 알림톡이 없어요.'); return; }
  if (!alimConf_().tpl('missed')) { ui.alert('수거 못함 알림톡 템플릿이 아직 연결되지 않았어요 (카카오 검수 후 스크립트 속성 TPL_MISSED).\n\n대기 ' + list.length + '건: ' + list.map(function (x) { return R_dateLabel_(x.date) + ' ' + x.name; }).join(', ')); return; }
  if (ui.alert('수거 못함 알림톡 보내기', list.map(function (x) { return R_dateLabel_(x.date) + ' ' + x.name + ' (' + shortRid_(x.rid) + ')'; }).join('\n') + '\n\n이 ' + list.length + '명에게 보낼까요?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var sent = 0, fail = 0;
  list.forEach(function (x) { var r = alimMissed_(x.rid); if (r.ok && !r.skipped) sent++; else if (!r.ok) fail++; });
  ui.alert('보냄 ' + sent + '건' + (fail ? ' / 못 보냄 ' + fail + '건 (「알림톡기록」 탭 확인)' : ''));
}
