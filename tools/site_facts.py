# 이수다 운영 기준 한 곳 모음 (2026-12-21)
# 화면 FAQ · FAQ JSON-LD · llms.txt · 구조화 데이터가 모두 여기서 나온다.
# 문구를 바꿀 때는 이 파일만 고치고 python3 tools/build_all.py 를 실행한다.
BASE = 'https://esuda.kr/'
KAKAO = 'https://pf.kakao.com/_DxoHVG/chat'
KAKAO_HOME = 'https://pf.kakao.com/_DxoHVG'
BLOG = 'https://blog.naver.com/esudakorea01'
DAANGN = 'https://www.daangn.com/kr/local-profile/vp1zuqx43rw3/'  # 당근 비즈프로필 '의류수거업체 이수다' (12-21 대표 제공)
BIZ_ID = BASE + '#business'

# 수거 시간 (2026-12-21 대표 확정): 평일만, 토·일 휴무
HOURS = {'seoul': '저녁 9시~새벽 4시', 'ilsan': '저녁 7시~새벽 2시', 'gimpo': '저녁 7시~새벽 2시'}
HOURS_24 = {'seoul': ('21:00', '04:00'), 'ilsan': ('19:00', '02:00'), 'gimpo': ('19:00', '02:00')}
HOURS_ALL = '서울은 저녁 9시~새벽 4시, 일산·김포는 저녁 7시~새벽 2시'

ITEMS_OK = '의류, 신발, 가방'
ITEMS_FREE = '커튼·카펫(따로 구분 포장, 매입 무게에서 제외), 얇은 이불·극세사 이불·담요'
ITEMS_NO = '솜이불(폐기 비용), 슬리퍼·짝 없는 신발, 부츠·털신발·어그, 가전·주방용품, 베개·방석·쿠션, 젖거나 심하게 오염된 옷'

A_PRICE = '매입 가격은 수출 시세에 따라 달라져요. 카카오채널로 문의하시면 현재 기준을 안내해 드려요.'
A_PAY = '센터에서 고객별로 따로 계량하고, 약 3일 안에 계량 사진과 함께 계좌로 입금해 드려요.'
A_SMALL = '네. 15kg 미만도 무료(무상)로 수거해요. 15kg 이상이면 무게에 따라 매입해요. 양 부담 없이 카톡으로 신청하세요.'
A_BLANKET = ('얇은 이불·극세사 이불·담요는 무상으로 수거해요. 솜이불은 폐기 비용이 들어 수거하지 않아요. '
             '커튼·카펫도 따로 구분해 포장해 주시면 무상으로 함께 가져가요(매입 무게에서는 빠져요).')
A_NO = ('의류·신발·가방을 수거해요. 솜이불, 슬리퍼·짝 없는 신발, 부츠·털신발·어그, 가전·주방용품, 베개·방석·쿠션, '
        '젖거나 심하게 오염된 옷은 수거하지 않아요. 헷갈리는 물건은 사진을 카톡으로 보내 주시면 확인해 드려요.')
A_PACK = '비닐, 박스, 쇼핑백, 마대 어디에 담아도 괜찮아요. 입구만 묶거나 닫아 주세요.'


def a_away(hours):
    return (f'네. 비대면 수거라 집에 안 계셔도 돼요. 수거일에 문 앞이나 공동현관 안쪽에 두시면 {hours} 사이에 가져가요. '
            '길가·도로변은 분실될 수 있어 안 돼요.')


def topic(name):
    """'마포구는' / '서울은' 처럼 받침에 맞는 조사"""
    c = ord(name[-1]) - 0xAC00
    return name + ('은' if 0 <= c < 11172 and c % 28 else '는')


def a_when(who, hours):
    return (f'{topic(who)} 평일 {hours} 사이에 비대면으로 가져가요. 토·일은 쉬어요. '
            '지역별 수거일이 정해져 있어 희망 날짜를 알려 주시면 가까운 수거일로 잡아 드려요.')


def area_faqs(who, hours, local):
    """구·동·지역 페이지 FAQ. AI 질문 말투 3개를 맨 위에, 답 첫 문장에 결론과 조건."""
    return [('양이 적어도 수거해 주나요?', A_SMALL),
            ('집에 없어도 되나요?', a_away(hours)),
            ('이불도 가져가나요?', A_BLANKET)] + list(local) + [
            (f'{who} 수거일은 언제인가요?', a_when(who, hours)),
            ('수거하지 않는 물건은 뭔가요?', A_NO),
            ('어떻게 담아서 내놓으면 되나요?', A_PACK),
            ('헌옷 매입 가격은 얼마인가요?', A_PRICE),
            ('입금은 언제 되나요?', A_PAY)]


HOME_FAQS = [
    ('양이 적어도 수거해 주나요?', A_SMALL),
    ('집에 없어도 되나요?', a_away(HOURS_ALL)),
    ('이불도 가져가나요?', A_BLANKET),
    ('언제 수거하나요?', f'평일에 수거하고 토·일은 쉬어요. {HOURS_ALL} 사이에 비대면으로 가져가요. 희망 날짜를 알려 주시면 가까운 수거일로 잡아 드려요.'),
    ('어떤 물건을 수거하나요? 안 되는 물건은요?', A_NO),
    ('어떻게 담아서 내놓으면 되나요?', A_PACK),
    ('헌옷 매입 가격은 얼마인가요?', A_PRICE),
    ('입금은 언제 되나요?', A_PAY),
]
def faq_ld(faqs):
    return {"@context": "https://schema.org", "@type": "FAQPage",
            "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faqs]}


def faq_html(faqs, cls=''):
    c = f' class="{cls}"' if cls else ''
    return ''.join(f'<details{c}><summary>{q}</summary><p>{a}</p></details>' for q, a in faqs)


def provider():
    return {"@type": "LocalBusiness", "@id": BIZ_ID, "name": "이수다", "url": BASE}


def service_ld(url, area_name, region_key, desc):
    """구·동·지역 페이지: 같은 업체(@id)가 그 지역에서 하는 '서비스'로 표시 (업체를 여러 개로 보이지 않게)"""
    o, c = HOURS_24[region_key]
    return {"@context": "https://schema.org", "@type": "Service",
            "name": f"{area_name} 헌옷 방문수거", "serviceType": "헌옷 방문수거·매입",
            "description": desc, "url": url, "image": BASE + "assets/og.png",
            "provider": provider(), "areaServed": {"@type": "AdministrativeArea", "name": area_name},
            "hoursAvailable": {"@type": "OpeningHoursSpecification",
                               "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], "opens": o, "closes": c},
            "offers": [{"@type": "Offer", "name": "15kg 미만 무료(무상) 방문수거", "price": "0", "priceCurrency": "KRW"},
                       {"@type": "Offer", "name": "15kg 이상 의류·신발·가방 무게별 매입",
                        "description": "매입 가격은 수출 시세에 따라 달라지며 카카오채널에서 현재 기준을 안내"}],
            "potentialAction": {"@type": "CommunicateAction", "name": "카카오톡으로 수거 신청", "target": KAKAO}}


def crumb_ld(items):
    """items: [(이름, url), ...]"""
    return {"@context": "https://schema.org", "@type": "BreadcrumbList",
            "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(items)]}


TRACK_TAG = '<script src="{rel}assets/track.js?v=1" defer></script>'
