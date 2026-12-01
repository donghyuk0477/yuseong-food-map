#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build index.html for the 대전 유성구 맛집·술집 지도 app.

Reads ../yuseong_map_data.json + ./src/*, writes ./index.html and ./assets/thumb_*.jpg
Run:  python3 build.py
"""
import json, math, os, random, re
from urllib.parse import quote
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
ASSETS = os.path.join(ROOT, "assets")
def _data_path():
    for p in (os.path.join(ROOT, "yuseong_map_data.json"),
              os.path.join(os.path.dirname(ROOT), "yuseong_map_data.json")):
        if os.path.exists(p):
            return p
    return os.path.join(ROOT, "yuseong_map_data.json")


DATA_PATH = _data_path()
CHECKED_AT = "2026.12.01"

# ---- map layout (stylized but faithful relative geography) -------------------
# 관평동 north-east / 죽동 mid-west / 궁동 mid-east-south / 봉명동 south along 갑천
LAYOUT = {
    "gwanpyeong": dict(cx=660, cy=300,  rx=228, ry=152, tag="above",
                       tone="#F4D580", edge="#B98E33", deep="#A2802C", seed=11),
    "jukdong":    dict(cx=238, cy=716,  rx=206, ry=150, tag="below",
                       tone="#C9DB9C", edge="#76913F", deep="#657C3C", seed=23),
    "gungdong":   dict(cx=524, cy=966,  rx=186, ry=136, tag="above",
                       tone="#E3BCD0", edge="#9B6584", deep="#875B75", seed=37),
    "bongmyeong": dict(cx=272, cy=1232, rx=210, ry=148, tag="below",
                       tone="#F1B58C", edge="#BF6F3D", deep="#B06438", seed=53),
}
HOOD_ORDER = ["bongmyeong", "gwanpyeong", "jukdong", "gungdong"]

# pin position inside its neighborhood blob, as a fraction of (rx, ry)
# 10 spots per dong, spread over four staggered rows so dots and labels never overlap
PINPOS = {
    # 봉명동 (rx 210, ry 148)
    "bongmyeong-jinwonso":        (-0.56, -0.62),
    "bongmyeong-sonuison":        ( 0.06, -0.66),
    "bongmyeong-busangalmaegi":   ( 0.64, -0.50),
    "bongmyeong-taepyeong":       (-0.76, -0.12),
    "bongmyeong-byeokdolgopchang":(-0.22, -0.04),
    "bongmyeong-hoyeonjae":       ( 0.34,  0.04),
    "bongmyeong-doritori":        ( 0.78,  0.20),
    "bongmyeong-jeil-ogyeopsal":  (-0.02,  0.28),
    "bongmyeong-padofishery":     (-0.54,  0.54),
    "bongmyeong-1984":            ( 0.10,  0.62),
    "bongmyeong-bakbongmyeong":   ( 0.66,  0.56),

    # 관평동 (rx 228, ry 152)
    "gwanpyeong-musoe":           (-0.70, -0.46),
    "gwanpyeong-sobacatsu":       (-0.14, -0.60),
    "gwanpyeong-matchandeul":     ( 0.46, -0.56),
    "gwanpyeong-yukhwatchan":     ( 0.80, -0.24),
    "gwanpyeong-laverita":        (-0.78,  0.14),
    "gwanpyeong-choi":            (-0.24,  0.02),
    "gwanpyeong-singsingi":       ( 0.32,  0.10),
    "gwanpyeong-goban":           ( 0.78,  0.22),
    "gwanpyeong-geda":            (-0.56,  0.62),
    "gwanpyeong-gwoem":           ( 0.06,  0.56),

    # 죽동 (rx 206, ry 150)
    "jukdong-oslo":               (-0.62, -0.56),
    "jukdong-628pasta":           ( 0.00, -0.70),
    "jukdong-malt":               ( 0.58, -0.52),
    "jukdong-junghwamongsik":     (-0.78, -0.04),
    "jukdong-jowatta":            (-0.20, -0.08),
    "jukdong-ando":               ( 0.40, -0.06),
    "jukdong-ajas":               ( 0.80,  0.16),
    "jukdong-adultpuberty":       (-0.66,  0.52),
    "jukdong-kimboknam":          (-0.08,  0.60),
    "jukdong-dokudoku":           ( 0.52,  0.54),

    # 궁동 (rx 186, ry 136)
    "gungdong-hunbul":            (-0.66, -0.56),
    "gungdong-byeoldal":          (-0.06, -0.66),
    "gungdong-dengdeng":          ( 0.60, -0.48),
    "gungdong-ricotaco":          (-0.56, -0.02),
    "gungdong-sankaku":           ( 0.04, -0.06),
    "gungdong-mine":              ( 0.66,  0.06),
    "gungdong-sasisacheol":       (-0.72,  0.46),
    "gungdong-bakkat":            (-0.16,  0.56),
    "gungdong-basiteu":           ( 0.38,  0.58),
    "gungdong-muguhi":            ( 0.74,  0.44),
}

BUCKETS = [
    dict(key="hansik",  label="한식",        color="#E8853D"),
    dict(key="ilsik",   label="중식/일식",   color="#D9536F"),
    dict(key="yangsik", label="양식",        color="#D9A227"),
    dict(key="gogi",    label="고기",        color="#9E5B3C"),
    dict(key="izakaya", label="이자카야/바", color="#7B6BB0"),
    dict(key="pocha",   label="포차/막걸리", color="#5E9C72"),
]
BUCKET_BY_ID = {
    # 봉명동
    "bongmyeong-jinwonso": "gogi",
    "bongmyeong-sonuison": "hansik",
    "bongmyeong-busangalmaegi": "gogi",
    "bongmyeong-taepyeong": "hansik",
    "bongmyeong-byeokdolgopchang": "gogi",
    "bongmyeong-jeil-ogyeopsal": "gogi",
    "bongmyeong-hoyeonjae": "gogi",
    "bongmyeong-doritori": "izakaya",
    "bongmyeong-padofishery": "pocha",
    "bongmyeong-1984": "izakaya",
    "bongmyeong-bakbongmyeong": "gogi",
    # 관평동
    "gwanpyeong-musoe": "gogi",
    "gwanpyeong-sobacatsu": "ilsik",
    "gwanpyeong-matchandeul": "gogi",
    "gwanpyeong-yukhwatchan": "gogi",
    "gwanpyeong-laverita": "yangsik",
    "gwanpyeong-choi": "ilsik",
    "gwanpyeong-singsingi": "pocha",
    "gwanpyeong-goban": "gogi",
    "gwanpyeong-geda": "izakaya",
    "gwanpyeong-gwoem": "izakaya",
    # 죽동
    "jukdong-oslo": "yangsik",
    "jukdong-628pasta": "yangsik",
    "jukdong-malt": "izakaya",
    "jukdong-junghwamongsik": "ilsik",
    "jukdong-jowatta": "gogi",
    "jukdong-ando": "ilsik",
    "jukdong-ajas": "gogi",
    "jukdong-adultpuberty": "izakaya",
    "jukdong-kimboknam": "izakaya",
    "jukdong-dokudoku": "izakaya",
    # 궁동
    "gungdong-hunbul": "gogi",
    "gungdong-byeoldal": "ilsik",
    "gungdong-dengdeng": "ilsik",
    "gungdong-ricotaco": "yangsik",
    "gungdong-sankaku": "ilsik",
    "gungdong-mine": "ilsik",
    "gungdong-sasisacheol": "pocha",
    "gungdong-bakkat": "pocha",
    "gungdong-basiteu": "izakaya",
    "gungdong-muguhi": "izakaya",
}
SHORT = {
    "bongmyeong-jinwonso": "진원소우",
    "bongmyeong-sonuison": "손의손",
    "bongmyeong-busangalmaegi": "부산갈매기",
    "bongmyeong-taepyeong": "태평소국밥",
    "bongmyeong-byeokdolgopchang": "벽돌곱창",
    "bongmyeong-jeil-ogyeopsal": "제일오겹살",
    "bongmyeong-hoyeonjae": "호연재",
    "bongmyeong-doritori": "도리토리",
    "bongmyeong-padofishery": "파도수산",
    "bongmyeong-1984": "1984작업실",
    "bongmyeong-bakbongmyeong": "박봉명생갈비",
    "gwanpyeong-musoe": "무쇠김치삼겹",
    "gwanpyeong-sobacatsu": "소바카츠",
    "gwanpyeong-matchandeul": "맛찬들",
    "gwanpyeong-yukhwatchan": "육화탄",
    "gwanpyeong-laverita": "라베리타",
    "gwanpyeong-choi": "초이다이닝",
    "gwanpyeong-singsingi": "싱싱이횟집",
    "gwanpyeong-goban": "고반식당",
    "gwanpyeong-geda": "게다",
    "gwanpyeong-gwoem": "굄",
    "jukdong-oslo": "오슬로",
    "jukdong-628pasta": "628파스타",
    "jukdong-malt": "더몰트하우스",
    "jukdong-junghwamongsik": "중화몽식",
    "jukdong-jowatta": "조와따",
    "jukdong-ando": "안도스시",
    "jukdong-ajas": "아자스",
    "jukdong-adultpuberty": "어른사춘기",
    "jukdong-kimboknam": "김복남맥주",
    "jukdong-dokudoku": "도쿠도쿠",
    "gungdong-hunbul": "훈불",
    "gungdong-byeoldal": "별달돈까스",
    "gungdong-dengdeng": "뎅뎅뎅",
    "gungdong-ricotaco": "리코타코",
    "gungdong-sankaku": "산카쿠",
    "gungdong-mine": "마인네",
    "gungdong-sasisacheol": "사시사철",
    "gungdong-bakkat": "바깥",
    "gungdong-basiteu": "바시트",
    "gungdong-muguhi": "무구히",
}
SUB_SHORT = {
    "bongmyeong-jinwonso": "소고기 무한리필",
    "bongmyeong-sonuison": "쭈꾸미 철판",
    "bongmyeong-busangalmaegi": "돼지 소금구이",
    "bongmyeong-taepyeong": "소국밥·내장탕",
    "bongmyeong-byeokdolgopchang": "한우곱창 모둠",
    "bongmyeong-jeil-ogyeopsal": "제주돼지 오겹살",
    "bongmyeong-hoyeonjae": "닭갈비·숯불구이",
    "bongmyeong-doritori": "이자카야·야키토리",
    "bongmyeong-padofishery": "모둠회·포차",
    "bongmyeong-1984": "다이닝펍",
    "bongmyeong-bakbongmyeong": "생갈비 소금구이",
    "gwanpyeong-musoe": "무쇠 김치삼겹",
    "gwanpyeong-sobacatsu": "돈가스·소바",
    "gwanpyeong-matchandeul": "숙성 소금구이",
    "gwanpyeong-yukhwatchan": "숙성 삼겹·모둠",
    "gwanpyeong-laverita": "파스타·샐러드",
    "gwanpyeong-choi": "소바·후토마끼",
    "gwanpyeong-singsingi": "모둠회·막회",
    "gwanpyeong-goban": "숙성 삼겹·모둠",
    "gwanpyeong-geda": "이자카야·사시미",
    "gwanpyeong-gwoem": "요리주점",
    "jukdong-oslo": "파스타·스테이크",
    "jukdong-628pasta": "파스타·스테이크",
    "jukdong-malt": "위스키 다이닝펍",
    "jukdong-junghwamongsik": "차돌짬뽕·덮밥",
    "jukdong-jowatta": "대패삼겹 무한리필",
    "jukdong-ando": "숙성 스시",
    "jukdong-ajas": "양갈비 숯불구이",
    "jukdong-adultpuberty": "이자카야·안주",
    "jukdong-kimboknam": "생맥주·안주",
    "jukdong-dokudoku": "이자카야·야키토리",
    "gungdong-hunbul": "불닭·갈매기살",
    "gungdong-byeoldal": "돈까스·우동",
    "gungdong-dengdeng": "연어덮밥·라멘",
    "gungdong-ricotaco": "타코·브리또",
    "gungdong-sankaku": "라멘·오니기리",
    "gungdong-mine": "데리야끼 덮밥",
    "gungdong-sasisacheol": "실내포차",
    "gungdong-bakkat": "포장마차",
    "gungdong-basiteu": "사케 이자카야",
    "gungdong-muguhi": "요리주점·나베",
}


# shorter label for the few long names, drawn on the map next to each pin
PIN_SHORT = {
    "bongmyeong-bakbongmyeong": "박봉명",
    "bongmyeong-1984": "1984",
    "gwanpyeong-musoe": "무쇠삼겹",
    "jukdong-malt": "몰트하우스",
}


def blob(cx, cy, rx, ry, seed, n=13, jitter=0.055):
    """Closed organic blob through jittered ellipse points (Catmull-Rom -> cubic)."""
    rnd = random.Random(seed)
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n + rnd.uniform(-0.045, 0.045)
        r = 1 + rnd.uniform(-jitter, jitter)
        pts.append((cx + math.cos(a) * rx * r, cy + math.sin(a) * ry * r))
    d = "M %.1f %.1f" % pts[0]
    for i in range(n):
        p0, p1, p2, p3 = pts[(i - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6.0, p1[1] + (p2[1] - p0[1]) / 6.0)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6.0, p2[1] - (p3[1] - p1[1]) / 6.0)
        d += " C %.1f %.1f %.1f %.1f %.1f %.1f" % (c1[0], c1[1], c2[0], c2[1], p2[0], p2[1])
    return d + " Z"


def lighten(hexcol, amt):
    h = hexcol.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    r = int(r + (255 - r) * amt); g = int(g + (255 - g) * amt); b = int(b + (255 - b) * amt)
    return "#%02X%02X%02X" % (r, g, b)


def hood_defs(hood, lay):
    hid = hood["id"]
    path = blob(lay["cx"], lay["cy"], lay["rx"], lay["ry"], lay["seed"])
    return (f'<clipPath id="clip-{hid}"><path d="{path}"/></clipPath>\n'
            f'          <radialGradient id="gh-{hid}" cx="38%" cy="24%" r="88%">\n'
            f'            <stop offset="0" stop-color="{lighten(lay["tone"], 0.28)}"/>\n'
            f'            <stop offset="0.62" stop-color="{lay["tone"]}"/>\n'
            f'            <stop offset="1" stop-color="{lighten(lay["tone"], -0.0) if False else lay["tone"]}"/>\n'
            f'          </radialGradient>')


def hood_markup(hood, lay, count):
    hid = hood["id"]
    path = blob(lay["cx"], lay["cy"], lay["rx"], lay["ry"], lay["seed"])
    inner = blob(lay["cx"], lay["cy"] + 6, lay["rx"] * 0.86, lay["ry"] * 0.84, lay["seed"] + 7, jitter=0.04)
    rnd = random.Random(lay["seed"] * 7 + 3)
    cx, cy, rx, ry = lay["cx"], lay["cy"], lay["rx"], lay["ry"]

    streets = []
    for i in range(2):
        y0 = cy + (i - 0.42) * ry * 1.35
        streets.append("M %.0f %.0f Q %.0f %.0f %.0f %.0f" % (
            cx - rx * 1.02, y0 + rnd.uniform(-18, 18),
            cx + rnd.uniform(-30, 30), y0 + rnd.uniform(-34, 34),
            cx + rx * 1.02, y0 + rnd.uniform(-22, 22)))
    streets.append("M %.0f %.0f Q %.0f %.0f %.0f %.0f" % (
        cx + rnd.uniform(-30, 30), cy - ry * 1.02,
        cx + rnd.uniform(-60, 60), cy + rnd.uniform(-20, 20),
        cx + rnd.uniform(-40, 40), cy + ry * 1.02))

    bld = []
    for i in range(10):
        bx = cx + rnd.uniform(-0.74, 0.74) * rx
        by = cy + rnd.uniform(-0.7, 0.7) * ry
        w, h = rnd.uniform(19, 38), rnd.uniform(13, 26)
        bld.append('<rect x="%.0f" y="%.0f" width="%.0f" height="%.0f" rx="2.5" transform="translate(%.0f %.0f) rotate(%.0f)"/>'
                   % (-w / 2, -h / 2, w, h, bx, by, rnd.uniform(-12, 12)))

    trees = []
    for i in range(4):
        tx = cx + rnd.uniform(-0.78, 0.78) * rx
        ty = cy + rnd.uniform(-0.72, 0.72) * ry
        trees.append('<use href="#tree" transform="translate(%.0f %.0f) scale(%.2f)"/>' % (tx, ty, rnd.uniform(0.8, 1.25)))

    if lay["tag"] == "above":
        tag_y = cy - ry * 1.42
    else:
        tag_y = cy + ry * 1.26

    return f'''<g class="hood" id="hood-{hid}" data-hood="{hid}" role="button" tabindex="0" aria-label="{hood['name']}, {count}곳, 눌러서 확대">
          <path class="hood-main" d="{path}" fill="url(#gh-{hid})" stroke="{lay['edge']}" stroke-width="3.6" filter="url(#blobShadow)"/>
          <g clip-path="url(#clip-{hid})">
            <g fill="none" stroke="#FFFCF2" stroke-width="9" stroke-linecap="round" opacity="0.8">{''.join('<path d="%s"/>' % s for s in streets)}</g>
            <g fill="{lay['deep']}" opacity="0.34">{''.join(bld)}</g>
            <g opacity="0.85">{trees}</g>
            <rect x="{cx - rx:.0f}" y="{cy - ry:.0f}" width="{rx * 2:.0f}" height="{ry * 2:.0f}" fill="url(#gShade)"/>
            <rect x="{cx - rx:.0f}" y="{cy - ry:.0f}" width="{rx * 2:.0f}" height="{ry * 2:.0f}" fill="url(#paperDots)" opacity="0.4"/>
          </g>
          <path d="{inner}" fill="none" stroke="#FFFDF6" stroke-width="1.8" opacity="0.4" stroke-dasharray="11 10" stroke-linecap="round"/>
          <g class="hood-tag" id="tag-{hid}" transform="translate({cx} {tag_y:.0f})">
            <rect class="tag-bg" x="-86" y="-26" width="172" height="52" rx="26" stroke="{lay['edge']}"/>
            <text class="tag-name" x="-15" y="1">{hood['name']}</text>
            <circle class="tag-dot" cx="55" cy="0" r="16" fill="{lay['deep']}"/>
            <text class="tag-count" id="cnt-{hid}" x="55" y="1">{count}</text>
          </g>
        </g>'''


def check_layout(data):
    """All 41 ids need a pin, a bucket and short names; pin spacing must stay clean."""
    ids = [v["id"] for v in data["venues"]]
    for name, table in (("PINPOS", PINPOS), ("BUCKET_BY_ID", BUCKET_BY_ID),
                        ("SHORT", SHORT), ("SUB_SHORT", SUB_SHORT)):
        missing = [i for i in ids if i not in table]
        extra = [i for i in table if i not in ids]
        if missing or extra:
            raise SystemExit("%s mismatch — missing %s / extra %s" % (name, missing, extra))
    for hid, lay in LAYOUT.items():
        pts = [(i, PINPOS[i]) for i in ids if i.startswith(hid + "-")]
        worst = (1e9, "", "")
        for a in range(len(pts)):
            for b in range(a + 1, len(pts)):
                dx = (pts[a][1][0] - pts[b][1][0]) * lay["rx"]
                dy = (pts[a][1][1] - pts[b][1][1]) * lay["ry"]
                dist = math.hypot(dx, dy)
                if dist < worst[0]:
                    worst = (dist, pts[a][0], pts[b][0])
        print("  pins %-11s %2d곳  min gap %5.1f units  (%s ~ %s)"
              % (hid, len(pts), worst[0], worst[1].split("-", 1)[1], worst[2].split("-", 1)[1]))
        if worst[0] < 46:
            raise SystemExit("pins too close in %s: %s / %s" % (hid, worst[1], worst[2]))


def main():
    data = json.load(open(DATA_PATH, encoding="utf-8"))
    hoods_in = {h["id"]: h for h in data["neighborhoods"]}
    buckets_by_key = {b["key"]: b for b in BUCKETS}
    check_layout(data)

    order = {hid: i for i, hid in enumerate(HOOD_ORDER)}
    rows = sorted(data["venues"], key=lambda v: (order[v["neighborhood_id"]], v["rank_in_hood"]))
    rank_total = {}
    for v in rows:
        rank_total[v["neighborhood_id"]] = rank_total.get(v["neighborhood_id"], 0) + 1

    venues = []
    for i, v in enumerate(rows):
        lay = LAYOUT[v["neighborhood_id"]]
        nx, ny = PINPOS[v["id"]]
        bk = BUCKET_BY_ID[v["id"]]
        name = v["name"]
        venues.append({
            "id": v["id"],
            "name": name,
            "short": SHORT[v["id"]],
            "pin": PIN_SHORT.get(v["id"], SHORT[v["id"]]),
            "type": v["type"],
            "hood": v["neighborhood"],
            "hoodId": v["neighborhood_id"],
            "rank": v["rank_in_hood"],
            "rankTotal": rank_total[v["neighborhood_id"]],
            "bucket": bk,
            "bucketLabel": buckets_by_key[bk]["label"],
            "color": buckets_by_key[bk]["color"],
            "subShort": SUB_SHORT[v["id"]],
            "desc": v["description_ko"],
            "menus": [{"name": m["name"], "price": m["price"]} for m in v["signature_menu"]],
            "price": v["price_range"],
            "hours": v["hours"],
            "closed": v.get("closed") or "",
            "phone": v.get("phone") or "",
            "addr": v.get("address_road") or v.get("address_jibeon") or "",
            "addrJib": v.get("address_jibeon") or "",
            "ratingValue": v.get("rating", {}).get("value"),
            "ratingSource": v.get("rating", {}).get("source") or "",
            "reviews": v.get("rating", {}).get("reviews"),
            "img": "assets/venue_%s.jpg" % v["id"],
            "thumb": "assets/thumb_%s.jpg" % v["id"],
            "naver": v.get("url_naver") or ("https://map.naver.com/p/search/" + quote(name)),
            "kakao": v.get("url_kakao") or ("https://map.kakao.com/?q=" + quote(name)),
            "x": round(lay["cx"] + nx * lay["rx"], 1),
            "y": round(lay["cy"] + ny * lay["ry"], 1),
            "signature": (v["signature_menu"][0]["name"].split("(")[0].strip() + " " +
                          v["signature_menu"][0]["price"]),
        })

    counts = {}
    for v in venues:
        counts[v["hoodId"]] = counts.get(v["hoodId"], 0) + 1

    hoods = []
    hood_svg = []
    defs_svg = []
    for hid in HOOD_ORDER:
        lay = LAYOUT[hid]
        h = hoods_in[hid]
        hoods.append({
            "id": hid, "name": h["name"], "en": h["name_en"], "vibe": h["vibe"],
            "cx": lay["cx"], "cy": lay["cy"], "rx": lay["rx"], "ry": lay["ry"],
        })
        hood_svg.append(hood_markup(h, lay, counts.get(hid, 0)))
        defs_svg.append(hood_defs(h, lay))

    payload = {
        "checkedAt": CHECKED_AT,
        "canvas": {"w": 1000, "h": 1480},
        "buckets": BUCKETS,
        "hoods": hoods,
        "venues": venues,
    }

    # thumbnails (320px wide, 16:9)
    os.makedirs(ASSETS, exist_ok=True)
    for v in venues:
        src = os.path.join(ASSETS, "venue_%s.jpg" % v["id"])
        dst = os.path.join(ASSETS, "thumb_%s.jpg" % v["id"])
        im = Image.open(src).convert("RGB")
        w, h = im.size
        th = int(h * 320 / w)
        im.resize((320, th), Image.LANCZOS).save(dst, "JPEG", quality=80, optimize=True)

    total = len(venues)
    matjip = sum(1 for v in venues if v["type"] == "맛집")
    suljip = sum(1 for v in venues if v["type"] == "술집")

    css = open(os.path.join(SRC, "styles.css"), encoding="utf-8").read()
    js = open(os.path.join(SRC, "app.js"), encoding="utf-8").read()
    tpl = open(os.path.join(SRC, "index.template.html"), encoding="utf-8").read()

    html = (tpl
            .replace("__CSS__", css)
            .replace("__DEFS__", "\n          ".join(defs_svg))
            .replace("__HOODS__", "\n        ".join(hood_svg))
            .replace("__TOTAL__", str(total))
            .replace("__MATJIP__", str(matjip))
            .replace("__SULJIP__", str(suljip))
            .replace("__DATA__", json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
            .replace("__JS__", js))

    out = os.path.join(ROOT, "index.html")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)

    print("wrote", out, "%.1f KB" % (len(html.encode("utf-8")) / 1024))
    print("venues:", len(venues), "hoods:", len(hoods))
    for b in BUCKETS:
        print("  ", b["label"], sum(1 for v in venues if v["bucket"] == b["key"]))
    print("  맛집", matjip, "/ 술집", suljip)
    for h in hoods:
        print("  ", h["name"], counts.get(h["id"]), "곳")
    missing = [v["img"] for v in venues if not os.path.exists(os.path.join(ROOT, v["img"]))]
    if missing:
        raise SystemExit("missing images: %s" % missing)
    print("images", len(venues), "ok")


if __name__ == "__main__":
    main()
