"""OSM(Overpass) 자료에서 역·터미널·항구와 지명을 골라 data/places.json 으로 저장한다.
사용법: python tools/build_places.py <overpass.json>   데이터 (c) OpenStreetMap contributors, ODbL"""
import json, os, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = "목포 나주 광주송정 광주 장성 정읍 김제 익산 전주 임실 남원 곡성 구례구 순천 여천 여수엑스포 광양 하동 진주 영암 해남 강진 전남장흥 보성 벌교 화순".split()
PORTS = {"목포항연안여객터미널": "목포항", "목포북항여객선터미널": "목포북항", "여수연안여객선터미널": "여수항", "여수엑스포여객선터미널": "여수엑스포항",
         "완도연안여객선터미널": "완도항", "녹동신항연안여객선터미널": "녹동항", "진도항": "진도항", "해남우수영여객선터미널": "우수영항", "땅끝여객선터미널": "땅끝항",
         "향화도항": "향화도항", "계마항": "계마항", "장흥 노력항": "노력항", "송공여객선터미널": "송공항", "나로도여객터미널": "나로도항", "군산여객터미널": "군산항"}
TERMINALS = {"유·스퀘어": "광주 유스퀘어", "나주시외버스터미널": "나주", "목포종합버스터미널": "목포", "순천종합버스터미널": "순천", "여수종합버스터미널": "여수",
             "동광양(중마)버스터미널": "동광양", "담양공용버스터미널": "담양", "장성시외버스터미널": "장성", "영광종합버스터미널": "영광", "함평공용터미널": "함평",
             "무안 터미널": "무안", "해남종합버스터미널": "해남", "강진시외버스터미널": "강진", "영암버스터미널": "영암", "장흥시외버스터미널": "장흥", "보성공용터미널": "보성",
             "고흥공용정류장": "고흥", "구례버스터미널": "구례", "곡성공영터미널": "곡성", "정읍공용버스터미널": "정읍", "남원공용버스터미널": "남원", "전주고속버스터미널": "전주",
             "익산시외고속버스터미널": "익산", "순창터미널": "순창", "화순시외버스공용정류장": "화순"}
# 역 사이 소요 시간(분). 시간표가 아니라 대략값이며 화면에 근사라고 표시한다
RAIL = [("목포", "나주", 24), ("나주", "광주송정", 9), ("광주송정", "장성", 14), ("광주송정", "정읍", 18), ("장성", "정읍", 20), ("정읍", "김제", 14), ("정읍", "익산", 16), ("김제", "익산", 10),
        ("광주", "광주송정", 15), ("여수엑스포", "여천", 8), ("여천", "순천", 13), ("순천", "구례구", 17), ("구례구", "곡성", 9), ("곡성", "남원", 10), ("남원", "임실", 20), ("임실", "전주", 17),
        ("전주", "익산", 15), ("순천", "광양", 8), ("광양", "하동", 13), ("하동", "진주", 25), ("목포", "영암", 12), ("영암", "해남", 9), ("해남", "강진", 9), ("강진", "전남장흥", 9),
        ("전남장흥", "보성", 12), ("보성", "벌교", 25), ("벌교", "순천", 22), ("보성", "화순", 50), ("화순", "광주송정", 30)]
els = json.load(open(sys.argv[1], encoding="utf-8"))["elements"]
at = lambda e: (round(e.get("lat", e.get("center", {}).get("lat", 0)), 5), round(e.get("lon", e.get("center", {}).get("lon", 0)), 5))
hubs, seen, towns = [], set(), []
for e in els:
    t, n = e["tags"], e["tags"].get("name", "")
    kind = name = None
    if t.get("railway") == "station" and n.removesuffix("역") in STATIONS:
        kind, name = "역", n.removesuffix("역")
    elif t.get("amenity") == "ferry_terminal" and n in PORTS:
        kind, name = "항구", PORTS[n]
    elif t.get("amenity") == "bus_station" and n in TERMINALS:
        kind, name = "터미널", TERMINALS[n]
    if kind and (kind, name) not in seen:
        seen.add((kind, name)); hubs.append([kind, name, *at(e)])
    if t.get("place") in ("city", "town", "village") and n and n[-1] in "시군읍면":
        towns.append([n, *at(e)])
    elif t.get("place") == "suburb" or (t.get("place") == "quarter" and n.endswith("동")):
        towns.append([n, *at(e)])
have = {h[1] for h in hubs if h[0] == "역"}
print("없는 것", set(STATIONS) - have, set(PORTS.values()) - {h[1] for h in hubs}, set(TERMINALS.values()) - {h[1] for h in hubs if h[0] == "터미널"})
json.dump(dict(hubs=hubs, rail=[r for r in RAIL if r[0] in have and r[1] in have], towns=towns),
          open(os.path.join(HERE, "data", "places.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("거점", len(hubs), "지명", len(towns))
