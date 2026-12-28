/**
 * 신한은행 다건이체 파일 만들기 — 범위: 파일 생성까지. 은행 업로드·승인·송금은 권한 있는 담당자가 직접 한다.
 *
 * 대상: 예약 시트에서 확정된 예약 중
 *   - 장부(N월 매입금액)에 같은 예약번호 줄이 있고 무게(F열)가 적혀 있으며
 *   - 지급액이 0보다 크고(15kg 이상) — 장부 금액(I열)이 숫자면 그 값, 비어 있으면 (무게-로스)×단가로 계산
 *   - 아직 이체 파일에 들어가지 않은 것
 * 15kg 미만(무상수거)은 파일에 넣지 않고 예약 시트에 '무상수거'로 표시한다.
 *
 * 결과: 대표 드라이브에 새 스프레드시트 '[신한 다건이체] 날짜' (업로드용 / 확인용 두 시트). 공유하지 않는다.
 * 은행 업로드 열 순서는 TRANSFER_COLUMNS 로 바꾼다(신한 샘플 양식에 맞춰 조정).
 * 카카오채널로 받은 예약(계좌가 채팅에만 있는 것)은 대상이 아니다.
 */

var BANK_CODES = {
  '신한은행': '088', 'KB국민은행': '004', '우리은행': '020', '하나은행': '081', 'NH농협은행': '011', 'IBK기업은행': '003',
  '카카오뱅크': '090', '토스뱅크': '092', '새마을금고': '045', '우체국': '071', 'SC제일은행': '023', '부산은행': '032',
  '대구은행': '031', '경남은행': '039', '광주은행': '034', '전북은행': '037', '수협은행': '007', '신협': '048',
  '케이뱅크': '089', '씨티은행': '027', '산림조합': '064', '저축은행': '050',
  // 증권사 (금융결제원 기관코드 — 첫 이체 때 은행 화면에서 기관명이 맞는지 한 번 확인)
  '키움증권': '264', '미래에셋증권': '238', '삼성증권': '240', 'NH투자증권': '247', '한국투자증권': '243', 'KB증권': '218',
  '신한투자증권': '278', '토스증권': '271', '카카오페이증권': '288', '대신증권': '267', '하나증권': '270', '메리츠증권': '287'
};

// 업로드용 시트 열 순서 = 신한 BizBank '자금이체 등록 > 파일불러오기' 지정 필드 순서
// (신한은행 '기업인터넷뱅킹 대량이체(급여이체)' 안내서: 입금은행, 입금계좌, 고객관리성명, 입금액, 출금통장표시, 입금통장표시)
// 입금은행은 반드시 은행코드 3자리, 입금통장표시는 최대 7자. 첫 행(항목명)은 불러올 때 '첫 행 제외' 체크.
var TRANSFER_COLUMNS = ['입금은행', '입금계좌', '고객관리성명', '입금액', '출금통장표시', '입금통장표시'];
var TRANSFER_SENDER_MEMO = '헌옷수거이수다';   // 입금통장표시: 고객 통장에 찍힐 글자 (최대 7자)
var TRANSFER_EXTRA_HEADERS = ['이체파일', '지급상태', '입금완료일'];  // 예약 시트 끝에 덧붙이는 열

function transferUnitPrice_() {
  var v = PropertiesService.getScriptProperties().getProperty('TRANSFER_UNIT_PRICE');
  return v ? +v : 250;
}

/** 예약 시트 머리글에 추가 열이 없으면 끝에 붙인다. 반환: 머리글 배열 */
function ensureTransferHeaders_(sh) {
  var hdr = (memoValues_(sh)[0] || []).slice(), added = false;
  TRANSFER_EXTRA_HEADERS.forEach(function (h) {
    if (hdr.indexOf(h) < 0) { sh.getRange(1, hdr.length + 1).setValue(h); hdr.push(h); added = true; }
  });
  if (added) memoDrop_('B:' + sh.getName());
  return hdr;
}

/** 장부에서 예약번호 줄 찾기 → {weight, loss, amount(장부 I열), row} | null */
function ledgerRowFor_(lss, dateStr, rid) {
  lss = ledgerOpen_(dateStr);           // 연도별 장부 (2027년 예약은 27년 장부에서 찾음)
  if (!lss) return null;
  var sh = ledgerMonthSheet_(lss, dateStr);
  if (!sh) return null;
  var v = memoValues_(sh, 'L:' + ledgerIdFor_(dateStr) + ':' + sh.getName()), LC = ledgerCols_(sh, v);   // 2026-12-28 같은 달 시트는 실행 중 한 번만 읽음
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][LC.memo - 1] || '').indexOf(rid) >= 0) {
      return { weight: v[i][LC.weight - 1], excl: LC.excl ? v[i][LC.excl - 1] : '', loss: v[i][LC.loss - 1], amount: v[i][LC.amount - 1], row: i + 1, memo: String(v[i][LC.memo - 1] || '') };
    }
  }
  return null;
}

/** 지급액 계산: 장부 금액이 숫자면 그대로('무상수거' 글자면 0), 아니면 장부와 같은 식 — 최종(무게-로스) ≥ 15kg 일 때 최종×단가 - 로스×로스단가 */
function payAmount_(lr, unit) {
  var w = +lr.weight;
  if (!(w > 0)) return { ok: false, reason: '무게 없음' };
  if (typeof lr.amount === 'number' && isFinite(lr.amount)) return { ok: true, amount: Math.round(lr.amount), source: '장부' };
  if (String(lr.amount || '').indexOf('무상') >= 0) return { ok: true, amount: 0, source: '장부' };
  var loss = +lr.loss || 0, net = w - (+lr.excl || 0) - loss;   // 2026-11-17 무상제외는 무게에서만 뺌
  if (net < 15) return { ok: true, amount: 0, source: '계산' };
  return { ok: true, amount: Math.round(net * unit - loss * lossUnitPrice_()), source: '계산' };
}

function digitsOnly_(s) { return String(s || '').replace(/[^0-9]/g, ''); }

/**
 * 다건이체 파일 만들기. 반환 {count, total, free, skipped:[{예약번호, 이유}], url}
 * opts.dryRun = true 면 파일·표시 없이 목록만 계산(시험용)
 */
function makeTransferFile(opts) { return memoRun_(function () { return makeTransferFile_(opts); }); }   // 2026-12-28 속도
function makeTransferFile_(opts) {
  opts = opts || {};
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { error: 'busy' };
  try {
    var sh = sheet_(SHEET_BOOK, BOOK_HEADERS);
    var hdr = ensureTransferHeaders_(sh);
    var data = memoValues_(sh);
    var col = function (h) { return hdr.indexOf(h); };
    var lid = PropertiesService.getScriptProperties().getProperty('LEDGER_ID');
    if (!lid) return { error: 'no_ledger' };
    var lss = null, unit = transferUnitPrice_();
    var now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
    var rows = [], check = [], marks = [], skipped = [], free = 0, total = 0, kakao = [], kakaoTotal = 0;
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[col('확정상태')]) !== '확정') continue;
      var refix = String(r[col('지급상태')] || '') === '계좌수정됨';   // 2026-12-03: 입금 실패 → 계좌 고친 줄은 다시 이체
      if (!refix && (String(r[col('이체파일')] || '') || String(r[col('지급상태')] || ''))) continue; // 이미 처리
      var rid = String(r[col('예약번호')]), date = fmtDate_(r[col('수거일')]);
      if (opts.dates && opts.dates.length && opts.dates.indexOf(date) < 0) continue;   // 2026-11-19: 하루치씩 정산
      var lr = ledgerRowFor_(lss, date, rid);
      var notYet = date >= Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); // 오늘 밤 수거 포함 아직 전 → '확인 필요'로 띄우지 않음
      if (!lr) { if (!notYet) skipped.push({ 예약번호: rid, 이유: '장부에 줄 없음' }); continue; }
      var pa = payAmount_(lr, unit);
      if (!pa.ok) { if (!notYet) skipped.push({ 예약번호: rid, 이유: pa.reason }); continue; }
      // 2026-11-17: 계량 화면으로 계량했는데 로스를 아직 확인 안 했으면 이번 이체에서 뺌
      if (typeof weighLossPending_ === 'function' && weighLossPending_(date, rid)) { skipped.push({ 예약번호: rid, 이유: '로스 미정 — 계량 화면 로스 탭에서 확인해 주세요' }); continue; }
      if (pa.amount <= 0) { free++; marks.push({ row: i + 1, file: '', state: '무상수거', rid: rid, lr: lr }); continue; }
      var bank = String(r[col('은행')]), code = BANK_CODES[bank];
      var acct = digitsOnly_(r[col('계좌번호')]);
      if (col('무상희망') >= 0 && String(r[col('무상희망')]) === '예') { free++; marks.push({ row: i + 1, file: '', state: '무상수거(고객 희망)', rid: rid, lr: lr }); continue; }
      // 2026-11-18 대표 결정: 카톡 예약은 이체는 따로(파일엔 없음), 매입 정산 알림톡만 이체 파일 만들 때 같이
      if (!acct && String(r[col('출처')]) === '카톡·직원') {
        var kp = typeof alimSettlePlan_ === 'function' ? alimSettlePlan_(rid, lr, pa.amount, '', true) : { skip: 'none' };
        if (kp.skip === 'settle_tpl') { skipped.push({ 예약번호: rid, 이유: '카톡 예약 — 매입 정산 알림톡 템플릿 승인 전이라 보류 (이체는 따로)' }); continue; }
        kakao.push({ rid: rid, amount: pa.amount }); kakaoTotal += pa.amount;
        marks.push({ row: i + 1, state: '따로이체(카톡)', rid: rid, lr: lr, amount: pa.amount });
        continue;
      }
      if (!acct) { skipped.push({ 예약번호: rid, 이유: '계좌 없음 — 고객에게 계좌를 받아 예약 시트에 넣어 주세요' }); continue; }
      if (!code || acct.length < 6) { skipped.push({ 예약번호: rid, 이유: '은행·계좌 확인 필요' }); continue; }
      var holder = String(r[col('예금주')] || r[col('이름')]);
      var rec = { '은행코드': code, '은행명': bank, '계좌번호': acct, '금액': pa.amount, '예금주': holder,
        '입금은행': code, '입금계좌': acct, '고객관리성명': holder, '입금액': pa.amount,
        '출금통장표시': holder.slice(0, 7), '입금통장표시': TRANSFER_SENDER_MEMO.slice(0, 7), '예약번호': rid, '수거일': date,
        '무게': lr.weight, '무상제외': lr.excl || '', '로스': lr.loss || '', '금액근거': pa.source, '장부행': lr.row };
      rows.push(TRANSFER_COLUMNS.map(function (h) { return rec[h]; }));
      check.push(rec); total += pa.amount;
      marks.push({ row: i + 1, state: '이체파일생성', rid: rid, lr: lr, amount: pa.amount });
    }
    var res = { count: rows.length, total: total, free: free, kakao: kakao.length, kakaoTotal: kakaoTotal, skipped: skipped, url: '' };
    if (opts.dryRun || !marks.length) { res.preview = check; res.marks = marks; return res; }
    var fileName = '';
    if (rows.length) {
      fileName = '[신한 다건이체] ' + now;
      var out = SpreadsheetApp.create(fileName);
      var up = out.getSheets()[0]; up.setName('업로드용');
      up.getRange(1, 1, 1, TRANSFER_COLUMNS.length).setValues([TRANSFER_COLUMNS]);
      up.getRange(2, 1, rows.length, TRANSFER_COLUMNS.length).setNumberFormat('@').setValues(rows.map(function (x) { return x.map(String); }));
      var ck = out.insertSheet('확인용');
      var ch = ['예약번호', '수거일', '예금주', '은행명', '은행코드', '계좌번호', '무게', '무상제외', '로스', '금액', '금액근거', '장부행'];
      ck.getRange(1, 1, 1, ch.length).setValues([ch]);
      ck.getRange(2, 1, check.length, ch.length).setValues(check.map(function (c) { return ch.map(function (h) { return h === '계좌번호' || h === '은행코드' ? "'" + c[h] : c[h]; }); }));
      ck.getRange(check.length + 3, 1, 1, 3).setValues([['합계', check.length + '건', total]]);
      res.url = out.getUrl();
    }
    marks.forEach(function (m) {
      sh.getRange(m.row, col('지급상태') + 1).setValue(m.state); memoSet_('B:' + sh.getName(), m.row, col('지급상태') + 1, m.state);
      if (noAlim_(m.lr)) { try { alimLog_('settle', m.rid, '', '안 보냄 (장부 메모 알림X)'); } catch (e) {} return; }   // 2026-11-19 특이 고객: 이체는 하고 알림톡만 안 보냄
      if (m.state === '이체파일생성') { sh.getRange(m.row, col('이체파일') + 1).setValue(fileName); memoSet_('B:' + sh.getName(), m.row, col('이체파일') + 1, fileName); }
      if (/^무상수거/.test(m.state)) { try { alimSettled_(m.rid, m.lr, 0, /고객 희망/.test(m.state) ? 'wish' : ''); } catch (e) { logError_('알림톡(무상수거)', e); } }
      // 2026-11-16 대표 결정: 입금 '예정' 안내를 이체 파일 만들 때 먼저 보내고, 송금은 그 뒤에
      if (m.state === '이체파일생성' && m.amount > 0) { try { alimSettled_(m.rid, m.lr, m.amount); } catch (e) { logError_('알림톡(입금 예정)', e); } }
      if (m.state === '따로이체(카톡)') { try { alimSettled_(m.rid, m.lr, m.amount, '', true); } catch (e) { logError_('알림톡(카톡 매입 정산)', e); } }
    });
    return res;
  } finally { lock.releaseLock(); }
}

/**
 * 은행에서 실제 송금을 마친 뒤 실행: 해당 이체 파일의 예약을 '입금완료'로 표시.
 * (입금 예정 알림톡은 이체 파일 만들 때 이미 보냄 — 여기서는 표시만)
 */
function markTransferPaid(fileName) {
  var sh = sheet_(SHEET_BOOK, BOOK_HEADERS);
  var hdr = ensureTransferHeaders_(sh), data = sh.getDataRange().getValues();
  var cF = hdr.indexOf('이체파일'), cS = hdr.indexOf('지급상태'), cD = hdr.indexOf('입금완료일');
  var today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'), n = 0;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][cF]) === String(fileName) && String(data[i][cS]) === '이체파일생성') {
      sh.getRange(i + 1, cS + 1).setValue('입금완료'); sh.getRange(i + 1, cD + 1).setValue(today); n++;
    }
  }
  return { updated: n };
}

/**
 * 정산 미리보기 (2026-11-18 대표 요청) — 이체 파일을 만들면 누구에게 얼마를, 어떤 알림톡 문구로 보내게 되는지
 * 파일·표시·발송 없이 '정산미리보기' 탭에 그대로 보여 줌. 확인 후 「신한 다건이체 파일 만들기」를 누르면 그때 실제로 나감.
 */
var PREVIEW_HEADERS = ['수거일', '예약번호', '이름', '처리', '금액', '알림톡', '받는번호', '문구', '버튼'];
function settlePreview_(dates) { return memoRun_(function () { return settlePreview0_(dates); }); }   // 2026-12-28 속도
function settlePreview0_(dates) {
  var r = makeTransferFile({ dryRun: true, dates: dates });
  if (r.error) return r;
  var conf = alimConf_(), tc = {}, rows = [];
  (r.marks || []).forEach(function (m) {
    var kk = m.state === '따로이체(카톡)', bk = bookRowByRid_(m.rid), paid = m.state === '이체파일생성' || kk, amt = paid ? m.amount : 0;
    var p = alimSettlePlan_(m.rid, m.lr, amt, /고객 희망/.test(m.state) ? 'wish' : '', kk);
    var row = { '수거일': bk ? bk.date('수거일') : '', '예약번호': shortRid_(m.rid), '이름': bk ? bk.get('이름') : '', '처리': kk ? '카톡 — 이체는 따로 (파일에 없음)' : paid ? '이체' : m.state,
      '금액': paid ? amt : 0, '알림톡': '', '받는번호': '', '문구': '', '버튼': '' };
    if (noAlim_(m.lr)) { row['알림톡'] = '안 보냄 (장부 메모에 알림X)'; rows.push(row); return; }
    if (p.skip) row['알림톡'] = p.skip === 'already' ? '이미 보냄 — 다시 안 감' : p.skip === 'wish_tpl' ? '안 감 — 무상 희망 알림톡 템플릿 승인 전' : '예약 없음';
    else {
      var id = conf.tpl(p.kind), to = String(p.phone || '').replace(/[^0-9]/g, '');
      if (!(id in tc)) tc[id] = solapiTemplate_(id);
      var t = tc[id];
      row['알림톡'] = ALIM_KINDS[p.kind].label + (/^01\d{8,9}$/.test(to) ? '' : ' (연락처 없음 — 안 감)') + (conf.on ? '' : ' (알림톡 꺼짐 — 안 감)');
      row['받는번호'] = to ? '****' + to.slice(-4) : '';
      row['문구'] = t ? fillVars_(t.content, p.vars) : '(템플릿 문구를 못 불러왔어요)';
      row['버튼'] = t ? t.buttons.map(function (b) { return '[' + b.name + '] ' + fillVars_(b.link, p.vars); }).join('\n') : '';
    }
    rows.push(row);
  });
  (r.skipped || []).forEach(function (s) {
    var bk = bookRowByRid_(s['예약번호']);
    rows.push({ '수거일': bk ? bk.date('수거일') : '', '예약번호': shortRid_(s['예약번호']), '이름': bk ? bk.get('이름') : '', '처리': '빠짐 — ' + s['이유'], '금액': '', '알림톡': '안 감', '받는번호': '', '문구': '', '버튼': '' });
  });
  return { ok: true, count: r.count, total: r.total, free: r.free, kakao: r.kakao, kakaoTotal: r.kakaoTotal, skipped: (r.skipped || []).length, rows: rows };
}
/** 2026-11-19: 정산할 수거일 묻기 — 비우면 전체. 반환 null(취소) | [] (전체) | ['2026-11-17', …] */
function askSettleDates_(ui, title) {
  var p = ui.prompt(title, '정산할 수거일을 넣어 주세요 (예: 11/17, 여러 날은 쉼표). 비우면 아직 정산 안 한 전체.', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return null;
  var R = rules_(), y = R.todayKST(new Date()).slice(0, 4), t = p.getResponseText().trim();
  if (!t) return [];
  var out = t.split(/[,\s]+/).filter(Boolean).map(function (s) { var m = /^(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})$/.exec(s); return m ? (m[1] || y) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : ''; });
  if (out.some(function (d) { return !R.parseYmd(d); })) { ui.alert('날짜를 "11/17"처럼 넣어 주세요.'); return null; }
  return out;
}
function noAlim_(lr) { return !!(lr && /알림\s*톡?\s*[xX×]/.test(String(lr.memo || ''))); }

function menuSettlePreview_() {
  var ui = SpreadsheetApp.getUi(), ds = askSettleDates_(ui, '정산 미리보기');
  if (ds === null) return;
  var r = writeSettlePreview_(ds);
  if (r.error) { ui.alert('실행하지 못했어요: ' + r.error); return; }
  ui.alert('정산 미리보기 (아직 아무것도 안 보냈어요)\n\n이체 ' + r.count + '건, 합계 ' + Number(r.total).toLocaleString('ko-KR') + '원\n무상수거 ' + r.free + '건' + (r.kakao ? '\n카톡 예약 ' + r.kakao + '건 ' + Number(r.kakaoTotal).toLocaleString('ko-KR') + '원 — 알림톡만, 이체는 따로' : '') + (r.skipped ? '\n빠짐 ' + r.skipped + '건 (주황색 줄)' : '') +
    '\n\n「정산미리보기」 탭에서 고객별 알림톡 문구를 확인하세요. 버튼 링크를 눌러 고객이 보게 될 사진 페이지도 볼 수 있어요.\n괜찮으면 「신한 다건이체 파일 만들기」를 누르면 그때 파일이 생기고 알림톡이 나가요.');
}
/** '정산미리보기' 탭에 쓰기 (메뉴·편집기 공용) */
function writeSettlePreview_(dates) {
  var r = settlePreview_(dates);
  if (r.error) return r;
  var sh = sheet_('정산미리보기', PREVIEW_HEADERS);
  sh.clear();
  sh.getRange(1, 1, 1, PREVIEW_HEADERS.length).setValues([PREVIEW_HEADERS]).setFontWeight('bold').setBackground('#eef7ea');
  if (r.rows.length) {
    sh.getRange(2, 1, r.rows.length, PREVIEW_HEADERS.length).setValues(r.rows.map(function (x) { return PREVIEW_HEADERS.map(function (h) { return x[h] == null ? '' : x[h]; }); }))
      .setVerticalAlignment('top').setWrap(true);
    r.rows.forEach(function (x, i) { if (/^빠짐/.test(x['처리'])) sh.getRange(i + 2, 1, 1, PREVIEW_HEADERS.length).setBackground('#fff4e5'); });
  }
  sh.setFrozenRows(1); sh.setColumnWidth(8, 420); sh.setColumnWidth(9, 260);
  try { sh.activate(); } catch (e) {}
  return r;
}

/** 스프레드시트 메뉴: 직원이 버튼으로 실행 */
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('이수다')
      .addItem('예약 찾기 (이름·연락처 뒤4자리·번호)', 'menuFindBooking_')
      .addItem('정산 검토표 만들기 (날짜별 무게·로스·사진)', 'menuSettleReview_')
      .addItem('계량 화면 코드 보기·바꾸기', 'menuWeighKey_')
      .addItem('장부에 무상제외 칸 추가 (한 번만)', 'menuAddExclColumns_')
      .addItem('장부에 연락처 칸 추가 (카톡 예약 알림톡, 한 번만)', 'menuSetupKakaoPhone_')
      .addItem('예약 취소 (예약번호 또는 날짜 번호)', 'menuCancel_')
      .addItem('예약 날짜 바꾸기 (예약번호 또는 날짜 번호)', 'menuMove_')
      .addItem('동선 짜기 (번호 확정)', 'menuRoute_')
      .addItem('현황판 새로 고침', 'menuDashboard_')
      .addItem('점검 메일 지금 보내기', 'menuReportNow_')
      .addItem('기사님 코드 보기·바꾸기', 'menuDriverKey_')
      .addItem('장부 번호 다시 매기기 (오늘 이후)', 'menuRenumber_')
      .addSeparator()
      .addItem('정산 미리보기 (이체·알림톡 문구, 보내지 않음)', 'menuSettlePreview_')
      .addItem('신한 다건이체 파일 만들기', 'menuMakeTransfer_')
      .addItem('이체 파일 입금완료 처리', 'menuMarkPaid_')
      .addItem('장부 금액 수식 채우기 (신청페이지 줄)', 'menuFillCalc_')
      .addSeparator()
      .addItem('예약 완료 알림톡 다시 보내기 (날짜 옮긴 고객)', 'menuRebook_')
      .addItem('입금 실패 알림톡 보내기 (지급상태 입금실패, 안 보낸 것)', 'menuPayFail_')
      .addToUi();
  } catch (e) {}
}
function menuMakeTransfer_() {
  var ui = SpreadsheetApp.getUi(), ds = askSettleDates_(ui, '신한 다건이체 파일 만들기 (알림톡이 나가요)');
  if (ds === null) return;
  var r = makeTransferFile({ dates: ds });
  if (r.error) { ui.alert('실행하지 못했어요: ' + r.error); return; }
  var msg = '이체 대상 ' + r.count + '건, 합계 ' + r.total.toLocaleString() + '원\n무상수거 ' + r.free + '건';
  if (r.kakao) msg += '\n\n카톡 예약 ' + r.kakao + '건 ' + Number(r.kakaoTotal).toLocaleString('ko-KR') + '원 — 매입 정산 알림톡만 보냈어요. 이체는 따로 해 주세요 (파일에 없음).';
  if (r.skipped.length) msg += '\n\n확인 필요 ' + r.skipped.length + '건:\n' + r.skipped.map(function (s) { return s.예약번호 + ' - ' + s.이유; }).join('\n');
  if (r.url) {
    msg += '\n\n파일: ' + r.url + '\n\n엑셀 바로 받기: ' + r.url.replace(/\/edit.*$/, '') + '/export?format=xlsx' +
      '\n→ 신한 BizBank 대량이체 > 파일불러오기 (첫 행 제외) > 수취인일괄조회 > 다음·승인' +
      '\n→ 송금 끝나면 메뉴 「이체 파일 입금완료 처리」';
  }
  ui.alert(msg);
}
function menuFillCalc_() {
  SpreadsheetApp.getUi().alert('신청페이지 줄 ' + fillLedgerCalc() + '곳에 금액 수식을 넣었어요.');
}
/** 아직 입금완료 처리 안 한 이체 파일 이름들 (최근 것 먼저) */
function pendingTransferFiles_() {
  var sh = sheet_(SHEET_BOOK, BOOK_HEADERS), hdr = ensureTransferHeaders_(sh), data = sh.getDataRange().getValues();
  var cF = hdr.indexOf('이체파일'), cS = hdr.indexOf('지급상태'), seen = {}, out = [];
  for (var i = 1; i < data.length; i++) {
    var f = String(data[i][cF] || '');
    if (f && String(data[i][cS]) === '이체파일생성' && !seen[f]) { seen[f] = 1; out.push(f); }
  }
  return out.sort().reverse();
}
function menuMarkPaid_() {
  var ui = SpreadsheetApp.getUi();
  var files = pendingTransferFiles_();
  if (!files.length) { ui.alert('입금완료 처리할 이체 파일이 없어요.'); return; }
  var p = ui.prompt('송금을 마친 이체 파일',
    '아직 입금완료 안 한 파일:\n' + files.join('\n') + '\n\n비워 두고 확인을 누르면 가장 최근 파일(' + files[0] + ')을 처리해요.', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  var name = p.getResponseText().trim() || files[0];
  var r = markTransferPaid(name);
  ui.alert(name + '\n' + r.updated + '건을 입금완료로 표시했어요.');
}
