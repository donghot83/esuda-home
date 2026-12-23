# 메인(index.html)의 FAQ 화면 글 · FAQ JSON-LD · 업체 구조화 데이터를 site_facts.py 기준으로 다시 넣는다.
# 사용: python3 tools/build_home.py  (보통은 build_all.py 가 부른다)
import os, re, sys, json
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import site_facts as F
R = os.path.dirname(D)
p = os.path.join(R, 'index.html')
s = open(p, encoding='utf-8').read()

biz = [{"@context": "https://schema.org", "@type": "WebSite", "@id": F.BASE + "#website", "name": "이수다",
        "alternateName": ["이수다무역", "esuda", "이수다 헌옷수거"], "url": F.BASE, "inLanguage": "ko"},
       {"@context": "https://schema.org", "@type": "LocalBusiness", "@id": F.BIZ_ID, "name": "이수다",
        "alternateName": ["이수다무역", "ESUDA TRADE", "이수다 헌옷수거"],
        "description": "서울 25개 구 전 지역·고양시 일산동구·일산서구·김포시 헌옷 비대면 방문수거 및 매입. "
                       "15kg 이상은 무게에 따라 매입, 15kg 미만도 무료(무상) 수거. 카카오톡 채널 '이수다'로 신청.",
        "url": F.BASE, "logo": F.BASE + "assets/logo.png", "image": F.BASE + "assets/og.png",
        "slogan": "다시 입을 수 있는 옷, 다음 쓰임으로 연결합니다.",
        "areaServed": [{"@type": "City", "name": "서울특별시"},
                       {"@type": "AdministrativeArea", "name": "고양시 일산동구"},
                       {"@type": "AdministrativeArea", "name": "고양시 일산서구"},
                       {"@type": "City", "name": "김포시"}],
        "knowsAbout": ["헌옷수거", "헌옷 방문수거", "헌옷 매입", "비대면 수거", "의류 재사용"],
        "contactPoint": {"@type": "ContactPoint", "contactType": "수거 신청·상담", "url": F.KAKAO, "availableLanguage": "Korean"},
        "makesOffer": [
            {"@type": "Offer", "name": "15kg 미만 헌옷 무료(무상) 방문수거", "price": "0", "priceCurrency": "KRW",
             "itemOffered": {"@type": "Service", "name": "헌옷 방문수거"}},
            {"@type": "Offer", "name": "15kg 이상 의류·신발·가방 무게별 매입",
             "description": "매입 가격은 수출 시세에 따라 달라지며 카카오채널에서 현재 기준을 안내",
             "itemOffered": {"@type": "Service", "name": "헌옷 매입"}}],
        "hasOfferCatalog": {"@type": "OfferCatalog", "name": "수거 시간(평일만, 토·일 휴무)", "itemListElement": [
            {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "서울 헌옷 비대면 방문수거", "url": F.BASE + "seoul/",
             "hoursAvailable": {"@type": "OpeningHoursSpecification", "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], "opens": "21:00", "closes": "04:00"}}},
            {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "일산·김포 헌옷 비대면 방문수거", "url": F.BASE + "ilsan/",
             "hoursAvailable": {"@type": "OpeningHoursSpecification", "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], "opens": "19:00", "closes": "02:00"}}}]},
        "sameAs": [F.KAKAO_HOME, F.BLOG, F.DAANGN]}]

ld1 = '<script type="application/ld+json">\n' + json.dumps(biz, ensure_ascii=False) + '\n</script>'
ld2 = '<script type="application/ld+json">' + json.dumps(F.faq_ld(F.HOME_FAQS), ensure_ascii=False) + '</script>'
blocks = re.findall(r'<script type="application/ld\+json">.*?</script>', s, flags=re.S)
assert len(blocks) == 2, len(blocks)
s = s.replace(blocks[0], ld1).replace(blocks[1], ld2)

s = re.sub(r'(<div class="faq">\n?\s*).*?(\s*</div>\n  </div>\n </section>)',
           lambda m: m.group(1) + F.faq_html(F.HOME_FAQS, 'rv').replace('</details><details', '</details>\n    <details') + m.group(2),
           s, count=1, flags=re.S)
if 'assets/track.js' not in s:
    s = s.replace('</body>', '<script src="assets/track.js?v=1" defer></script>\n</body>', 1)
open(p, 'w', encoding='utf-8').write(s)
print('home ok')
