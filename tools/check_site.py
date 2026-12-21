# 홈페이지 자동 검사: 문구 규칙 · 화면 FAQ = FAQ JSON-LD · 링크 · sitemap/llms.txt 누락 · 지우면 안 되는 파일
# 사용: python3 tools/check_site.py   (문제가 있으면 목록을 보여 주고 실패로 끝남)
import os, re, sys, json, html
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import site_facts as F
from build_meta import pages
R = os.path.dirname(D)
errs = []


def err(where, msg):
    errs.append(f'{where}: {msg}')


def text(s):
    return html.unescape(re.sub(r'<[^>]+>', '', s)).strip()


# 1) 지우면 안 되는 파일
for f in ['google6a925bbb77860ca2.html', 'googled15ef78494e7e3f9.html', 'f523b50c602cc7ec21298dd537787502.txt', 'CNAME', '.nojekyll']:
    if not os.path.exists(os.path.join(R, f)):
        err(f, '지우면 안 되는 파일이 없음')

# 2) 금지 표현 (CLAUDE.md 표현 규칙)
BAN = [(r'kg\s*당\s*[\d,]+\s*원|[\d,]+\s*원\s*/\s*kg|1\s*kg\s*[\d,]+\s*원', 'kg당 단가 숫자'),
       (r'bit\.ly|vo\.la|han\.gl', '단축 링크'),
       (r'플러스\s*매입|브랜드\s*(옷|의류)?\s*별도\s*매입', '플러스매입·브랜드 별도 매입'),
       (r'오늘\s*신청[^.。]{0,10}오늘\s*수거|당일\s*수거|\d+\s*분\s*(안|이내|내)\s*(답|회신)', '지킬 수 없는 약속'),
       (r'15\s*kg\s*미만[은는]?\s*매입\s*(못|안|불가)', '부정 표현(15kg 미만 매입 불가)'),
       (r'01[016789]-?\d{3,4}-?\d{4}', '전화번호'),
       (r'마진|수익률', '수익·마진 표현')]
PS = pages()
targets = [(x['rel'] or '/', open(x['path'], encoding='utf-8').read()) for x in PS]
targets.append(('llms.txt', open(os.path.join(R, 'llms.txt'), encoding='utf-8').read()))
for where, s in targets:
    body = re.sub(r'<script(?! type="application/ld\+json").*?</script>|<style.*?</style>', '', s, flags=re.S)
    for pat, why in BAN:
        m = re.search(pat, body)
        if m:
            err(where, f'금지 표현({why}): "{m.group(0)}"')

# 3) 페이지별 검사
TRACK = re.search(r"var API = '([^']+)'", open(os.path.join(R, 'assets/track.js'), encoding='utf-8').read()).group(1)
CFG = re.search(r"apiUrl:\s*'([^']+)'", open(os.path.join(R, 'assets/apply-config.js'), encoding='utf-8').read()).group(1)
if TRACK != CFG:
    err('assets/track.js', '서버 주소가 apply-config.js 와 다름')
for x in PS:
    where, s = x['rel'] or '/', open(x['path'], encoding='utf-8').read()
    lds = []
    for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', s, re.S):
        try:
            v = json.loads(raw)
            lds += v if isinstance(v, list) else [v]
        except Exception as e:
            err(where, f'구조화 데이터 JSON 오류: {e}')
    can = re.search(r'<link rel="canonical" href="([^"]+)">', s)
    if not can or can.group(1) != F.BASE + x['rel']:
        err(where, 'canonical 주소가 페이지 주소와 다름')
    if 'assets/track.js' not in s:
        err(where, '클릭 집계(track.js) 빠짐')
    for href in re.findall(r'href="(https?://pf\.kakao\.com[^"]*)"', s):
        if href not in (F.KAKAO, F.KAKAO_HOME):
            err(where, f'카톡 링크가 다름: {href}')
    if F.KAKAO not in s:
        err(where, '카톡 신청 링크 없음')
    faq = [v for v in lds if v.get('@type') == 'FAQPage']
    if x['rel'].startswith('guide'):
        continue
    if len(faq) != 1:
        err(where, f'FAQPage 구조화 데이터가 {len(faq)}개')
        continue
    ld_qa = [(q['name'], q['acceptedAnswer']['text']) for q in faq[0]['mainEntity']]
    vis = [(text(q), text(a)) for q, a in re.findall(r'<details[^>]*><summary>(.*?)</summary><p>(.*?)</p></details>', s, re.S)]
    if ld_qa != vis:
        err(where, '화면 FAQ와 FAQ JSON-LD가 다름')
    qs = [q for q, _ in ld_qa]
    for need in ['양이 적어도 수거해 주나요?', '집에 없어도 되나요?', '이불도 가져가나요?']:
        if need not in qs[:3]:
            err(where, f'FAQ 맨 위 3개에 "{need}" 없음')
    allfaq = ' '.join(a for _, a in ld_qa)
    for need in ['토·일', '공동현관', '솜이불', '15kg 미만도 무료', '약 3일']:
        if need not in allfaq:
            err(where, f'FAQ에 운영 기준 "{need}" 없음')

# 4) sitemap · llms.txt 누락
sm = open(os.path.join(R, 'sitemap.xml'), encoding='utf-8').read()
llms = open(os.path.join(R, 'llms.txt'), encoding='utf-8').read()
locs = re.findall(r'<loc>(.*?)</loc>', sm)
for x in PS:
    u = F.BASE + x['rel']
    if u not in locs:
        err('sitemap.xml', f'{u} 빠짐')
    if f'({u})' not in llms and x['rel']:
        err('llms.txt', f'{u} 빠짐')
for u in locs:
    if u not in [F.BASE + x['rel'] for x in PS]:
        err('sitemap.xml', f'없는(또는 noindex) 페이지 {u}')
for need in ['토·일 휴무', F.HOURS['seoul'], F.HOURS['ilsan'], '15kg 미만도 무료', F.KAKAO]:
    if need not in llms:
        err('llms.txt', f'"{need}" 없음')

if errs:
    print('검사 실패', len(errs), '건')
    print('\n'.join(' - ' + e for e in errs))
    sys.exit(1)
print('검사 통과:', len(PS), '페이지')
