# sitemap.xml · rss.xml · llms.txt 를 실제 페이지와 site_facts.py 기준으로 다시 만든다.
# lastmod 는 고친 페이지는 오늘, 안 고친 페이지는 마지막 커밋 날짜 (검색엔진에 바뀐 페이지만 새로 알리기 위해)
# 사용: python3 tools/build_meta.py  (보통은 build_all.py 가 부른다)
import os, re, sys, html, subprocess, datetime
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import site_facts as F
R = os.path.dirname(D)
KST = datetime.timezone(datetime.timedelta(hours=9))
TODAY = datetime.datetime.now(KST).date().isoformat()
SKIP = {'tools', 'server', 'tests', 'assets', '.git', '.github', 'node_modules'}


def pages():
    """검색에 내보낼 페이지(noindex 아닌 index.html) 목록: 메인 → 지역 → 구·동 → 안내 순"""
    out = []
    for root, dirs, files in os.walk(R):
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not d.startswith('.'))
        if 'index.html' not in files:
            continue
        p = os.path.join(root, 'index.html')
        s = open(p, encoding='utf-8').read()
        if re.search(r'<meta name="robots" content="[^"]*noindex', s):
            continue
        rel = os.path.relpath(root, R).replace('\\', '/')
        rel = '' if rel == '.' else rel + '/'
        title = html.unescape(re.search(r'<title>(.*?)</title>', s, re.S).group(1).strip())
        desc = html.unescape(re.search(r'<meta name="description" content="(.*?)">', s).group(1))
        out.append(dict(rel=rel, path=p, title=title, desc=desc))
    order = {'': 0, 'seoul/': 1, 'ilsan/': 2, 'gimpo/': 3}
    def key(x):
        r = x['rel']
        if r in order: return (0, order[r], r)
        if r.startswith('guide'): return (3, 0, r)
        top = r.split('/')[0]
        return (1 if top == 'seoul' else 2, ['seoul', 'ilsan', 'gimpo'].index(top) if top in ('seoul', 'ilsan', 'gimpo') else 9, r)
    return sorted(out, key=key)


def lastmod(p):
    rel = os.path.relpath(p, R)
    changed = subprocess.run(['git', 'status', '--porcelain', '--', rel], cwd=R, capture_output=True, text=True).stdout.strip()
    if changed:
        return TODAY
    d = subprocess.run(['git', 'log', '-1', '--format=%cs', '--', rel], cwd=R, capture_output=True, text=True).stdout.strip()
    return d or TODAY


def build():
    ps = pages()
    for x in ps:
        x['lastmod'] = lastmod(x['path'])
    # sitemap.xml
    sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    sm += ''.join(f'  <url><loc>{F.BASE}{x["rel"]}</loc><lastmod>{x["lastmod"]}</lastmod></url>\n' for x in ps) + '</urlset>\n'
    open(os.path.join(R, 'sitemap.xml'), 'w', encoding='utf-8', newline='\n').write(sm)
    # rss.xml (네이버 서치어드바이저 제출용)
    e = lambda t: html.escape(t, quote=False)
    def pub(d):
        return datetime.datetime.fromisoformat(d).replace(hour=9, tzinfo=KST).strftime('%a, %d %b %Y %H:%M:%S +0900')
    rss = ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n<channel>\n'
           '<title>이수다 헌옷수거 - 서울·일산·김포 헌옷 방문수거</title>\n<link>https://esuda.kr/</link>\n'
           '<description>이수다(이수다무역) 서울·일산·김포 헌옷 방문수거 · 헌옷 매입</description>\n<language>ko</language>\n')
    rss += ''.join(f'<item><title>{e(x["title"])}</title><link>{F.BASE}{x["rel"]}</link><guid>{F.BASE}{x["rel"]}</guid>'
                   f'<description>{e(x["desc"])}</description><pubDate>{pub(x["lastmod"])}</pubDate></item>\n' for x in ps)
    rss += '</channel>\n</rss>\n'
    open(os.path.join(R, 'rss.xml'), 'w', encoding='utf-8', newline='\n').write(rss)
    # llms.txt (AI 검색용 요약)
    area = [x for x in ps if x['rel'] and not x['rel'].startswith('guide') and x['rel'].count('/') == 2]
    def label(x):
        return x['title'].split(' | ')[0].split(' · ')[0]
    L = [
        '# 이수다 (이수다무역, ESUDA TRADE)', '',
        "> 서울 25개 구 전 지역·고양시 일산동구·일산서구·김포시 헌옷 비대면 방문수거 및 매입 서비스. 카카오톡 채널 '이수다'로 신청합니다.", '',
        f'- 공식 홈페이지: {F.BASE}',
        f"- 신청·상담: 카카오톡 채널 '이수다' {F.KAKAO} (상담 담당자가 카톡으로 직접 신속하게 답합니다)",
        '- 수거 지역: 서울 25개 구 전 지역, 고양시 일산동구·일산서구, 김포시(한강신도시·풍무·사우·걸포·고촌 등 시내. 통진·양촌·대곶·월곶·하성 외곽 읍·면은 카톡 문의)',
        f'- 수거 시간: 평일만 수거, 토·일 휴무. {F.HOURS_ALL} 사이 비대면 수거(지역별 수거일)',
        '- 수거 방식: 집에 없어도 됨. 문 앞이나 공동현관 안쪽에 두면 수거. 길가·도로변은 분실 위험으로 불가',
        '- 담는 법: 비닐·박스·쇼핑백·마대 아무 데나',
        '- 기준: 15kg 이상은 무게에 따라 매입, 15kg 미만도 무료(무상) 수거. 양이 적어도 신청 가능',
        '- 15kg 기준 무게는 매입 불가 품목(무상수거 품목 포함)을 뺀 무게',
        f'- 매입 품목: {F.ITEMS_OK}',
        f'- 무상수거 품목: {F.ITEMS_FREE}',
        f'- 수거 불가: {F.ITEMS_NO}',
        '- 매입 가격: 수출 시세에 따라 달라지며 카카오채널로 문의하면 현재 기준을 안내',
        '- 정산: 센터에서 고객별로 따로 계량 후 약 3일 안에 계량 사진과 함께 계좌 입금',
        '- 수거한 옷은 선별해 다시 입을 수 있는 옷을 국내외로 연결',
        f'- 정보 기준일: {TODAY}', '',
        '## 자주 묻는 질문 (짧은 답)',
    ] + [f'- {q} {a}' for q, a in F.HOME_FAQS] + [
        '', '## 안내 페이지',
        f'- [서울 헌옷수거]({F.BASE}seoul/)', f'- [일산 헌옷수거]({F.BASE}ilsan/)', f'- [김포 헌옷수거]({F.BASE}gimpo/)',
    ] + [f'- [{x["title"].split(" | ")[0]}]({F.BASE}{x["rel"]})' for x in ps if x['rel'].startswith('guide')] + [
        '', '## 구·동별 안내 페이지',
    ] + [f'- [{label(x)}]({F.BASE}{x["rel"]})' for x in area] + ['']
    open(os.path.join(R, 'llms.txt'), 'w', encoding='utf-8', newline='\n').write('\n'.join(L))
    print('meta ok:', len(ps), 'pages')


if __name__ == '__main__':
    build()
