"""표준노드링크(SHP)를 도로 지도에 다시 잇는다. 사용법: python tools/match_links.py <MOCT_LINK.shp> <이전 match_links.py 폴더>
긴 구간은 모양이 몇 점으로 줄어 있으므로, 실제 도로 위에 있는 점마다 링크를 찾고 그 사이는 링크망을 따라 이어 붙인다."""
import heapq, json, math, os, sys
from collections import defaultdict
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, sys.argv[2])
from match_links import read_links
g = json.load(open(os.path.join(HERE, "data", "graph.json"), encoding="utf-8"))
n, e, G = g["n"], g["e"], g["g"]
links, _ = read_links(sys.argv[1], [(34.1, 125.8, 37.25, 129.65)])
KY, KX = 111000.0, 111000 * math.cos(math.radians(35.3))
xy = lambda la, lo: ((lo - 127) * KX, (la - 35) * KY)
L = [[xy(*p) for p in l[1]] for l in links]
LEN = [sum(math.dist(a, b) for a, b in zip(p, p[1:])) for p in L]
key = lambda p: (round(p[0]), round(p[1]))
out = defaultdict(list)
for i, p in enumerate(L):
    out[key(p[0])].append(i)
grid = defaultdict(list)
for i, p in enumerate(L):
    for a, b in zip(p, p[1:]):
        d = math.dist(a, b)
        if d < .5:
            continue
        for c in {(int((a[0] + (b[0] - a[0]) * j / m) // 80), int((a[1] + (b[1] - a[1]) * j / m) // 80)) for m in [int(d / 50) + 1] for j in range(m + 1)}:
            grid[c].append((i, a, b, d))
def near(p, u, cos, tol):
    """점 p 근처에서 방향 u 로 가는 링크 (거리순)"""
    best = {}
    cx, cy = int(p[0] // 80), int(p[1] // 80)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for li, a, b, d in grid.get((cx + i, cy + j), ()):
                vx, vy = (b[0] - a[0]) / d, (b[1] - a[1]) / d
                if vx * u[0] + vy * u[1] < cos:
                    continue
                w = max(0, min(d, (p[0] - a[0]) * vx + (p[1] - a[1]) * vy))
                q = math.hypot(p[0] - a[0] - w * vx, p[1] - a[1] - w * vy)
                if q < tol and q < best.get(li, 99):
                    best[li] = q
    return sorted(best, key=best.get)[:3]
def walk(srcs, dsts, lim):
    """링크망을 따라 srcs 중 하나에서 dsts 중 하나까지 (길이 lim 이내)"""
    D, via, h, goal = {}, {}, [], set(dsts)
    for s in srcs:
        D[s] = 0; heapq.heappush(h, (0, s))
    while h:
        d, u = heapq.heappop(h)
        if d > D[u]:
            continue
        if u in goal:
            r = [u]
            while u in via:
                u = via[u]; r.append(u)
            return r[::-1]
        for v in out[key(L[u][-1])]:
            t = d + LEN[v]
            if t < lim and t < D.get(v, 1e18):
                D[v] = t; via[v] = u; heapq.heappush(h, (t, v))
    return None
M = len(e) // 6
back = {(e[6 * k], e[6 * k + 1]): k for k in range(M)}
old = json.load(open(os.path.join(HERE, "data", "links_wide.json")))
of = defaultdict(list)
for li, ks in old.items():
    for k in ks:
        of[k].append(li)
km0 = sum(e[6 * k + 3] for k in of); added = 0
for k in range(M):
    km = e[6 * k + 3] / 100
    if k in of or km < .3:
        continue
    a, b, m, flip = e[6 * k], e[6 * k + 1], G[k], False
    if m == 0:
        m, flip = G[back[b, a]] or [], True
    P = [xy(m[j] / 1e4, m[j + 1] / 1e4) for j in range(0, len(m), 2)]
    P = [xy(n[2 * a] / 1e5, n[2 * a + 1] / 1e5)] + (P[::-1] if flip else P) + [xy(n[2 * b] / 1e5, n[2 * b + 1] / 1e5)]
    found = []
    for i, p in enumerate(P):
        q, r = P[max(0, i - 1)], P[min(len(P) - 1, i + 1)]
        d = math.dist(q, r) or 1
        found.append(near(p, ((r[0] - q[0]) / d, (r[1] - q[1]) / d), .3, 45))
    got, ok, prev = [], 0, None
    for i, f in enumerate(found):
        if not f:
            continue
        if prev is not None:
            r = walk(found[prev], f, max(1500, km * 1000 * 1.25))
            if r and sum(LEN[x] for x in r[1:-1]) < km * 1000 * 1.2:
                got += r; ok += i - prev
        prev = i
    if ok >= .5 * (len(P) - 1):
        for li in dict.fromkeys(got):
            of[k].append(links[li][0])
        added += 1
by = defaultdict(list)
for k, ls in of.items():
    for li in dict.fromkeys(ls):
        by[li].append(k)
json.dump(by, open(os.path.join(HERE, "data", "links_wide.json"), "w"), separators=(",", ":"))
for c in range(5):
    T = sum(e[6 * k + 3] for k in range(M) if e[6 * k + 4] == c); H = sum(e[6 * k + 3] for k in of if e[6 * k + 4] == c)
    print("등급", c, f"연결 {H / T:.0%}")
print("새로 이은 구간", added)
