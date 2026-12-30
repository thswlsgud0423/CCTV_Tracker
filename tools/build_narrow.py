"""골목길·농로(OSM)를 큰길 지도에 이어 data/narrow.json 으로 저장한다.
사용법: python tools/build_narrow.py <Overpass 타일 폴더>     데이터 (c) OpenStreetMap contributors, ODbL
큰길과 두 곳 이상 이어지는 좁은 길만 남긴다. 막다른 길은 도주로가 아니므로 뺀다."""
import glob, json, math, os, sys
from collections import defaultdict
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
g = json.load(open(os.path.join(HERE, "data", "graph.json"), encoding="utf-8"))
kept = {(g["n"][2 * i], g["n"][2 * i + 1]): i for i in range(len(g["n"]) // 2)}
MAIN = {"motorway", "trunk", "primary", "secondary", "tertiary"}
pos, seen, mnb, nnb, cls = {}, set(), defaultdict(set), defaultdict(set), {}
for f in glob.glob(os.path.join(sys.argv[1], "*.json")):
    for w in json.load(open(f, encoding="utf-8"))["elements"]:
        if w["id"] in seen or "nodes" not in w:
            continue
        seen.add(w["id"]); t = w["tags"]
        if t.get("access") in ("private", "no") or t.get("area") == "yes":
            continue
        main = t["highway"].replace("_link", "") in MAIN
        for i, q in zip(w["nodes"], w["geometry"]):
            if q: pos[i] = (round(q["lat"] * 1e5), round(q["lon"] * 1e5))
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            if a == b or a not in pos or b not in pos: continue
            if main: mnb[a].add(b); mnb[b].add(a)
            else: nnb[a].add(b); nnb[b].add(a); cls[min(a, b), max(a, b)] = 1 if t["highway"] == "track" else 0
KX = math.cos(math.radians(35))
dist = lambda a, b: math.hypot((pos[a][0] - pos[b][0]) * 1.11, (pos[a][1] - pos[b][1]) * 1.11 * KX)  # m
def attach(p):
    """큰길 위의 점 p -> (한쪽 교차로, 다른쪽 교차로, 위치 비율)"""
    if pos[p] in kept: return kept[pos[p]], kept[pos[p]], 0
    ends = []
    for q in list(mnb[p])[:2]:
        prev, cur, d = p, q, dist(p, q)
        while pos[cur] not in kept:
            nx = [x for x in mnb[cur] if x != prev]
            if len(nx) != 1: break
            d += dist(cur, nx[0]); prev, cur = cur, nx[0]
        if pos[cur] in kept: ends.append((kept[pos[cur]], d))
    if not ends: return None
    if len(ends) == 1: return ends[0][0], ends[0][0], 0
    return ends[0][0], ends[1][0], round(1000 * ends[0][1] / max(1, ends[0][1] + ends[1][1]))
at = {p: a for p in nnb if p in mnb and (a := attach(p))}
lost = sum(p in mnb for p in nnb) - len(at)
todo = [p for p in nnb if len(nnb[p]) == 1 and p not in at]
while todo:
    p = todo.pop()
    if p in at or len(nnb[p]) != 1: continue
    q = nnb[p].pop(); nnb[q].discard(p)
    if len(nnb[q]) == 1: todo.append(q)
node = {p for p in nnb if nnb[p] and (p in at or len(nnb[p]) != 2)}
E, used = [], set()
for a in node:
    for b in nnb[a]:
        path, prev, cur = [a, b], a, b
        while cur not in node:
            nx = [x for x in nnb[cur] if x != prev]
            if not nx: break
            prev, cur = cur, nx[0]; path.append(cur)
        k = (min(a, cur), max(a, cur), min(path[1], path[-2]), max(path[1], path[-2]))
        if cur in node and cur != a and k not in used:
            used.add(k); E.append((a, cur, path))
# 서로 다른 큰길 구간을 잇는 덩어리만 남긴다. 큰길과 만나는 점은 통과하지 않는 끝점으로 본다
par = {}
def find(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
def end(p, i): return ("e", i) if p in at else p
for i, (a, b, _) in enumerate(E):
    x, y = end(a, i), end(b, i)
    par.setdefault(x, x); par.setdefault(y, y); par[find(x)] = find(y)

touch = defaultdict(set)
for i, (a, b, _) in enumerate(E):
    r = find(end(a, i))
    for p in (a, b):
        if p in at: touch[r].add(at[p][:2] if at[p][0] <= at[p][1] else at[p][1::-1])
keep = [(a, b, p) for i, (a, b, p) in enumerate(E) if len(touch[find(end(a, i))]) > 1]
ids = {}
for a, b, _ in keep: ids.setdefault(a, len(ids)); ids.setdefault(b, len(ids))
e, G = [], []
for a, b, p in keep:
    e += [ids[a], ids[b], max(1, round(sum(map(dist, p, p[1:])))), int(any(cls.get((min(x, y), max(x, y))) for x, y in zip(p, p[1:])))]
    m = p[1:-1]; m = [m[int((i + .5) * len(m) / 4)] for i in range(4)] if len(m) > 4 else m
    G.append([c for x in m for c in pos[x]])
B = [34.25, 126.2, 35.75, 127.95]
json.dump(dict(box=B, n=[c for p in ids for c in pos[p]], e=e, g=G, at=[x for p in ids if p in at for x in (ids[p], *at[p])]),
          open(os.path.join(HERE, "data", "narrow.json"), "w"), separators=(",", ":"))
print("길", len(seen), "큰길 접점", len(at), "못 이은 접점", lost, "| 남은 교차점", len(ids), "구간", len(keep), "농로 포함", sum(e[3::4]), "MB", round(os.path.getsize(os.path.join(HERE, "data", "narrow.json")) / 1e6, 1))
