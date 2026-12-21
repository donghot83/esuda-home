/*
 * 홈페이지 카톡 버튼 클릭 · 유입 경로 기록 (2026-12-21)
 * - "이번 주 홈페이지에서 카톡 신청 버튼 몇 번?", "ChatGPT·네이버에서 몇 명 왔나?"를 숫자로 보려고 만든 것
 * - 신청 화면(/apply/)이 쓰는 예약 서버의 방문기록 탭에 함께 쌓는다 (단계 이름 hp_view / hp_kakao)
 * - 이름·연락처 등 개인정보는 보내지 않는다. 하루 단위 임의 방문번호만 쓴다.
 * - 서버 주소는 assets/apply-config.js 의 apiUrl 과 같아야 한다 (tools/check_site.py 가 확인)
 */
(function () {
  var API = 'https://script.google.com/macros/s/AKfycbzfJtvFVJXiGbHxX5_K0dLXal1juWNC93Df1JeYIf3iLjg3IgJrCqYcfJn9vBV1lTIasQ/exec';
  var h = location.hostname;
  if (!/(^|\.)esuda\.kr$/.test(h)) return; // 미리보기·로컬에서는 기록하지 않음
  var ls = window.localStorage, ss = window.sessionStorage;
  function get(st, k) { try { return st.getItem(k) || ''; } catch (e) { return ''; } }
  function set(st, k, v) { try { st.setItem(k, v); } catch (e) {} }

  // 방문번호: 신청 화면과 같은 방식(하루 동안 같은 번호)
  var day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  var sv = get(ls, 'esuda_sid'), sid;
  if (sv.slice(0, 10) === day) sid = sv.slice(11); else { sid = Math.random().toString(36).slice(2, 10); set(ls, 'esuda_sid', day + ' ' + sid); }

  var ua = navigator.userAgent;
  var dev = /KAKAOTALK/i.test(ua) ? '카톡' : (/iPhone|iPad|Android/i.test(ua) ? '모바일' : 'PC');
  if (get(ls, 'esuda_staff') === '1') dev += '·직원';

  // 어디서 왔는지: utm_source 또는 이전 페이지 주소 → 짧은 이름
  function name(x) {
    x = String(x || '').toLowerCase();
    var map = [['chatgpt', 'chatgpt'], ['openai', 'chatgpt'], ['perplexity', 'perplexity'], ['gemini', 'gemini'], ['bard.google', 'gemini'],
      ['claude', 'claude'], ['copilot', 'copilot'], ['bing', 'bing'], ['naver', 'naver'], ['google', 'google'], ['daum', 'daum'],
      ['kakao', 'kakao'], ['daangn', 'daangn'], ['karrot', 'daangn'], ['instagram', 'instagram'], ['youtube', 'youtube'], ['facebook', 'facebook']];
    for (var i = 0; i < map.length; i++) if (x.indexOf(map[i][0]) >= 0) return map[i][1];
    return x.replace(/^www\./, '').slice(0, 30) || 'direct';
  }
  var src = get(ss, 'esuda_src'), landed = false;
  if (!src) {
    var m = /[?&]utm_source=([^&#]+)/.exec(location.search), ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
    if (/(^|\.)esuda\.kr$/.test(ref)) ref = '';
    src = m ? name(decodeURIComponent(m[1])) : name(ref);
    set(ss, 'esuda_src', src); landed = true;
  }

  function send(step, info) {
    var body = JSON.stringify({ action: 'track', sid: sid, step: step, info: String(info).slice(0, 80), dev: dev });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(API, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return;
      fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  var path = location.pathname;
  if (landed) send('hp_view', src + '|' + path);   // 홈페이지에 처음 들어온 순간만 1번

  var clicked = {};
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href*="pf.kakao.com"]') : null;
    if (!a) return;
    var pos = a.getAttribute('data-pos') || 'link';
    if (clicked[pos]) return; clicked[pos] = 1;      // 같은 버튼 연타는 1번만
    send('hp_kakao', src + '|' + pos + '|' + path);
  }, true);
})();
