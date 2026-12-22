/* ===== 고객 사진을 기사님 목록에서 보기 (2026-12-18 대표 요청) =====
 * 1) 고객 [준비 완료] 화면에서 놓아둔 모습 사진(선택, 최대 3장) → readyPhoto_ → 드라이브 '이수다 수거사진' 폴더 + '준비사진' 탭
 * 2) 기사님 목록: 신청 때 올린 사진 + 준비 사진 장수만 목록에 싣고(it.cph), 사진 자체는 driverCustPhotos_ 로 따로 받음
 *    → 목록 여는 속도는 그대로. 2026-12-21부터 화면이 목록을 띄운 뒤 뒤에서 미리 받아 둬서 누르면 바로 뜸.
 */
var SHEET_READYPHOTO = '준비사진';
var READYPHOTO_HEADERS = ['수거일', '예약번호', '파일ID', '시각'];
var READYPHOTO_MAX = 3;

function readyPhotoRows_() {
  var sh = ss_().getSheetByName(SHEET_READYPHOTO);
  return sh ? sh.getDataRange().getValues().slice(1) : [];
}
/** 그날 예약번호별 준비 사진 파일ID {rid: [id…]} */
function readyPhotoIdsByRid_(date) {
  var out = {};
  readyPhotoRows_().forEach(function (r) { if (fmtDate_(r[0]) === date) (out[String(r[1])] = out[String(r[1])] || []).push(String(r[2])); });
  return out;
}

/* 2026-12-21 사진 보기 속도(대표 요청): 목록 만들 때 예약별 사진 파일ID를 서버 저장본에 둠 → 사진 받을 때 예약 시트를 다시 안 읽음.
 * 파일ID는 휴대폰으로 보내지 않음. */
var CPH_CACHE_SEC = 21600;
function cphIdsSave_(map) {
  try { var c = CacheService.getScriptCache(); Object.keys(map).forEach(function (rid) { c.put('cph_' + rid, JSON.stringify(map[rid]), CPH_CACHE_SEC); }); } catch (e) {}
}
function cphIdsFor_(rid) {
  try { var hit = CacheService.getScriptCache().get('cph_' + rid); if (hit) return JSON.parse(hit); } catch (e) {}
  var out = { ready: [], apply: [] };
  readyPhotoRows_().forEach(function (r) { if (String(r[1]) === rid && out.ready.length < READYPHOTO_MAX) out.ready.push(String(r[2])); });
  var bk = bookData_(), cId = bk.col('예약번호'), cPh = bk.col('사진');
  if (cPh >= 0) for (var i = 1; i < bk.data.length; i++) if (String(bk.data[i][cId]) === rid) { out.apply = applyPhotoIds_(bk.data[i][cPh]).slice(0, 3); break; }
  return out;
}
/** 드라이브 파일 여러 개를 한꺼번에(동시에) 받아 base64 로 — 안 되면 한 장씩 */
function driveB64All_(ids) {
  var out = ids.map(function () { return ''; });
  if (!ids.length) return out;
  try {
    var tok = ScriptApp.getOAuthToken();
    var rs = UrlFetchApp.fetchAll(ids.map(function (id) {
      return { url: 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true };
    }));
    rs.forEach(function (r, i) { if (r.getResponseCode() === 200) out[i] = Utilities.base64Encode(r.getBlob().getBytes()); });
  } catch (e) {}
  ids.forEach(function (id, i) { if (!out[i]) try { out[i] = Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()); } catch (e) {} });
  return out;
}
/** 예약 시트 '사진' 칸(신청 때 사진: 'ESD-…_1.jpg https://drive.google.com/file/d/ID/view' 줄들) → 파일ID 목록 */
function applyPhotoIds_(cell) {
  return String(cell || '').split('\n').map(function (l) { var m = /\/d\/([\w-]{10,})/.exec(l) || /[?&]id=([\w-]{10,})/.exec(l); return m ? m[1] : ''; })
    .filter(Boolean);
}

/** {action:'readyPhoto', reservationId, data(base64 JPEG)} → {ok, count} — 고객용, 돌려주는 값에 개인정보 없음 */
function readyPhoto_(b) {
  var rid = String(b && b.reservationId || '').toUpperCase().trim();
  if (/^\d{4}-[A-Z0-9]{4}$/.test(rid)) rid = resolveRid_(rid) || rid;
  if (!/^ESD-\d{6}-[A-Z0-9]{4}$/.test(rid)) return { ok: false, error: 'bad_id' };
  var data = String(b.data || '').replace(/^data:image\/\w+;base64,/, '');
  if (!data || data.length > PHOTO_MAX_B64) return { ok: false, error: 'too_large' };
  var bk = bookData_(), cId = bk.col('예약번호'), row = null;
  for (var i = 1; i < bk.data.length; i++) if (String(bk.data[i][cId]) === rid) { row = bk.data[i]; break; }
  if (!row) return { ok: false, error: 'not_found' };
  if (String(row[bk.col('확정상태')]) !== '확정') return { ok: false, error: 'not_active' };
  var date = fmtDate_(row[bk.col('수거일')]);
  var n = readyPhotoRows_().filter(function (r) { return String(r[1]) === rid; }).length;
  if (n >= READYPHOTO_MAX) return { ok: false, error: 'too_many' };
  var file = photoFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', '준비_' + date + '_' + rid + '_' + (n + 1) + '.jpg'));
  sheet_(SHEET_READYPHOTO, READYPHOTO_HEADERS).appendRow([date, rid, file.getId(), Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss')]);
  try { CacheService.getScriptCache().remove('cph_' + rid); } catch (e) {}
  driverCacheClear_(date);
  return { ok: true, count: n + 1 };
}

/** {action:'driverCustPhotos', key, id(예약번호)} → {ok, ready:[base64…], apply:[base64…]} — 기사님 코드 필요 */
function driverCustPhotos_(b) {
  if (!checkDriverKey_(b.key)) return { ok: false, error: 'forbidden' };
  var rid = String(b.id || '');
  if (!/^ESD-\d{6}-[A-Z0-9]{4}$/.test(rid)) return { ok: false, error: 'bad_request' };
  var ids = cphIdsFor_(rid), all = driveB64All_(ids.ready.concat(ids.apply));
  var ready = all.slice(0, ids.ready.length).filter(Boolean), apply = all.slice(ids.ready.length).filter(Boolean);
  return { ok: true, ready: ready, apply: apply };
}
