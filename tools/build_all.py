# 홈페이지 전체 다시 만들기 (문구를 바꾼 뒤 이것만 실행)
#   python3 tools/build_all.py
# 순서: 지역 3p → 서울 구 25p → 일산·김포 동 14p(+사례 카드) → 메인 FAQ·구조화 데이터 → sitemap·rss·llms.txt → 자동 검사
import os, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__))
for f in ['make_region_pages.py', 'make_gu_pages.py', 'make_dong_pages.py', 'build_home.py', 'build_meta.py', 'check_site.py']:
    print('▶', f)
    subprocess.run([sys.executable, os.path.join(D, f)], check=True)
