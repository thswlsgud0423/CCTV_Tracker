// 포위망 계산 엔진. 화면과 분리되어 Node 에서도 시험할 수 있다.
// 모든 시각은 "발견 시각 = 0분". 도주는 마지막 확인 시각(-gap 분)에 시작한 것으로 센다.
function createEngine(g, places, nar) {
  const N = g.n.length / 2, M = g.e.length / 6, INF = Infinity;
  const lat = new Float64Array(N), lon = new Float64Array(N);
  for (let i = 0; i < N; i++) { lat[i] = g.n[2 * i] / 1e5; lon[i] = g.n[2 * i + 1] / 1e5; }
  const from = new Int32Array(M), to = new Int32Array(M), base = new Float64Array(M), km = new Float64Array(M), cls = new Uint8Array(M);
  for (let k = 0; k < M; k++) { from[k] = g.e[6 * k]; to[k] = g.e[6 * k + 1]; base[k] = g.e[6 * k + 2] / 1000; km[k] = g.e[6 * k + 3] / 100; cls[k] = g.e[6 * k + 4]; }
  let w = base.slice();
  const csr = key => { const h = new Int32Array(N + 1), a = new Int32Array(M); for (let k = 0; k < M; k++) h[key[k] + 1]++; for (let i = 0; i < N; i++) h[i + 1] += h[i]; const p = h.slice(); for (let k = 0; k < M; k++) a[p[key[k]]++] = k; return [h, a]; };
  const [oh, oa] = csr(from), [ih, ia] = csr(to);
  const la1 = lat.reduce((a, b) => Math.max(a, b)), lo1 = lon.reduce((a, b) => Math.max(a, b));
  const border = Uint8Array.from({ length: N }, (_, i) => lat[i] > la1 - .03 || lon[i] > lo1 - .03 ? 1 : 0);  // 자료 끝 = 내륙으로 빠져나감

  // w: 도주자 통과 시간, wa: 군·경찰 통과 시간, live: 측정 속도(km/h, 없으면 0)
  // 측정값이 없는 구간은 안전한 쪽으로 잡는다. 도주자는 막힘없이, 군과 경찰은 같은 등급 도로의 지금 평균 정체만큼 느리게 간다
  let wa = base.slice(); const live = new Float32Array(M);
  function setTraffic(list) {
    w = base.slice(); wa = base.slice(); live.fill(0); const c = [0, 0, 0, 0, 0], all = [0, 0, 0, 0, 0], tb = [0, 0, 0, 0, 0], tm = [0, 0, 0, 0, 0];
    for (let i = 0; i + 1 < list.length; i += 2) { const k = list[i], v = Math.min(120, Math.max(5, list[i + 1])); if (k < M) { w[k] = wa[k] = Math.max(1e-5, km[k] / v * 60); live[k] = v; c[cls[k]] += km[k]; tb[cls[k]] += base[k]; tm[cls[k]] += w[k]; } }
    const slow = c.map((_, i) => tb[i] ? Math.max(1, tm[i] / tb[i]) : 1.3);
    for (let k = 0; k < M; k++) { all[cls[k]] += km[k]; if (!live[k]) wa[k] = base[k] * slow[cls[k]]; }
    return { share: c.map((x, i) => x / all[i]), slow };
  }
  const dist = (a, b, c, d) => { const x = (d - b) * Math.cos(a * Math.PI / 180) * 111.32, y = (c - a) * 110.57; return Math.hypot(x, y); };
  const core = (() => {                               // 들어올 수도 나갈 수도 있는 교차로만 출발지로 쓴다
    const run = (h, a, end) => { const s = new Uint8Array(N), q = [seed]; s[seed] = 1; while (q.length) { const u = q.pop(); for (let p = h[u]; p < h[u + 1]; p++) { const v = end[a[p]]; if (!s[v]) { s[v] = 1; q.push(v); } } } return s; };
    let seed = 0, m = INF; for (let i = 0; i < N; i++) { const d = dist(35.16, 126.85, lat[i], lon[i]); if (d < m && oh[i + 1] - oh[i] > 2 && ih[i + 1] - ih[i] > 2) { m = d; seed = i; } }
    const a = run(oh, oa, to), b = run(ih, ia, from); return a.map((x, i) => x & b[i]);
  })();
  function nearest(la, lo) { let b = -1, bd = INF; for (let i = 0; i < N; i++) { if (!core[i]) continue; const d = dist(la, lo, lat[i], lon[i]); if (d < bd) { bd = d; b = i; } } return b; }

  // 최단 시간. seeds: [[교차로, 시각]...], sp: 속도 배율, max: 이 시각까지만, W: 구간 시간, wall: 지나갈 수 없는 구간
  let hk = new Float64Array(1 << 19), hv = new Int32Array(1 << 19);
  function dijkstra(seeds, sp = 1, max = INF, W = w, wall = null) {
    const D = new Float64Array(N).fill(INF), via = new Int32Array(N).fill(-1); let n = 0;
    const push = (k, v) => { let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
    for (const [v, t] of seeds) if (t < D[v]) { D[v] = t; push(t, v); }
    while (n) {
      const d = hk[0], u = hv[0]; n--;
      if (n) { const k = hk[n], v = hv[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; }
      if (d > D[u]) continue; if (d > max) break;
      for (let p = oh[u]; p < oh[u + 1]; p++) { const k = oa[p]; if (wall && wall[k]) continue; const t = d + W[k] / sp, v = to[k]; if (t < D[v]) { D[v] = t; via[v] = k; push(t, v); } }
    }
    return { D, via };
  }
  function pathTo(via, v) { const e = []; while (via[v] >= 0) { e.push(via[v]); v = from[via[v]]; } return e.reverse(); }

  // 최소 절단(Dinic). isS 에서 isT 로 가는 모든 길을 끊는 가장 싼 구간 묶음. 값이 같으면 안쪽 것을 고른다. 끊을 수 없으면 null
  const BIG = 1e6, SIREN = 1.25;                   // 경찰 긴급 주행: 교통 흐름의 1.25배
  function minCut(isS, isT, capOf, far) {
    const cap = new Int32Array(M), f = new Int32Array(M);
    for (let k = 0; k < M; k++) cap[k] = isS[from[k]] && isS[to[k]] ? 0 : capOf(k);
    const S = []; for (let i = 0; i < N; i++) if (isS[i]) { if (isT[i]) return null; for (let p = oh[i]; p < oh[i + 1]; p++) if (!isS[to[oa[p]]]) { S.push(i); break; } }
    const lv = new Int32Array(N), q = new Int32Array(N), it = new Int32Array(N); let flow = 0;
    const bfs = () => {
      lv.fill(-1); let h = 0, t = 0, hit = false; for (const s of S) { lv[s] = 0; q[t++] = s; }
      while (h < t) { const u = q[h++]; if (isT[u]) { hit = true; continue; }
        for (let p = oh[u]; p < oh[u + 1]; p++) { const k = oa[p], v = to[k]; if (lv[v] < 0 && f[k] < cap[k] && !isS[v]) { lv[v] = lv[u] + 1; q[t++] = v; } }
        for (let p = ih[u]; p < ih[u + 1]; p++) { const k = ia[p], v = from[k]; if (lv[v] < 0 && f[k] > 0 && !isS[v]) { lv[v] = lv[u] + 1; q[t++] = v; } } }
      return hit;
    };
    const step = (u, i) => {                          // i 번째 이웃: 앞쪽은 정방향, 뒤쪽은 되돌림
      const a = oh[u + 1] - oh[u]; if (i < a) { const k = oa[oh[u] + i]; return [k, to[k], cap[k] - f[k], 1]; }
      const j = ih[u] + i - a; if (j >= ih[u + 1]) return null; const k = ia[j]; return [k, from[k], f[k], -1];
    };
    while (bfs()) {
      it.fill(0);
      for (const s of S) for (;;) {
        const st = []; let u = s, ok = false;
        for (;;) {
          if (isT[u]) { ok = true; break; }
          const x = step(u, it[u]);
          if (!x) { lv[u] = -1; if (!st.length) break; u = st.pop().u; it[u]++; continue; }
          if (x[2] > 0 && lv[x[1]] === lv[u] + 1) { st.push({ u, k: x[0], r: x[2], s: x[3] }); u = x[1]; } else it[u]++;
        }
        if (!ok) break;
        const m = Math.min(...st.map(x => x.r)); for (const x of st) f[x.k] += x.s * m; flow += m; if (flow >= BIG) return null;
      }
    }
    let side = Uint8Array.from(lv, x => x >= 0 ? 1 : 0); const cut = [];
    if (far) {                                        // 같은 값이면 바깥쪽 절단: 막을 시간을 더 번다
      const B = new Uint8Array(N), Q = []; for (let i = 0; i < N; i++) if (isT[i]) { B[i] = 1; Q.push(i); }
      while (Q.length) { const v = Q.pop(); for (let p = ih[v]; p < ih[v + 1]; p++) { const k = ia[p], u = from[k]; if (!B[u] && !isS[u] && f[k] < cap[k]) { B[u] = 1; Q.push(u); } } for (let p = oh[v]; p < oh[v + 1]; p++) { const k = oa[p], u = to[k]; if (!B[u] && !isS[u] && f[k] > 0) { B[u] = 1; Q.push(u); } } }
      side = B.map(x => x ? 0 : 1);
    }
    for (let i = 0; i < N; i++) if (isS[i]) side[i] = 1;
    for (let k = 0; k < M; k++) if (side[from[k]] && !side[to[k]] && cap[k] > 0) cut.push(k);
    return { cut, side, flow };
  }

  // 자료 끝(내륙)까지 이어지는 바깥 지역. 섬·반도 끝처럼 막다른 곳은 막을 필요가 없다
  function outside(D, T) {
    const o = new Uint8Array(N), q = []; for (let i = 0; i < N; i++) if (border[i] && D[i] > T) { o[i] = 1; q.push(i); }
    while (q.length) { const v = q.pop(); for (let p = ih[v]; p < ih[v + 1]; p++) { const u = from[ia[p]]; if (!o[u] && D[u] > T) { o[u] = 1; q.push(u); } } }
    return o;
  }

  function rng(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // 도주자 성향 (van Droffelaar 외 2025, 경찰 전문가 면담에 바탕): 침착한 도주자는 카메라 한 대를 30초 돌아가는 것만큼 꺼리고, 당황한 도주자는 넓고 빠른 길을 고른다
  let MIX = true; const HOT = [.65, .7, .9, 1.2, 1.4], eyes = new Uint8Array(M); (places.shy || []).forEach((x, i, a) => { if (i % 2) eyes[a[i - 1]] = x; }); const shy = k => .5 * eyes[k];   // 고정된 카메라 자료(tools/build_shy.js). 받은 목록을 쓰면 새로고침 때 배치가 달라진다
  // 도로 선호를 흔들어 만든 도주 경로 표본. 길목의 중요도와 경찰 선점 위치를 정하는 데 쓴다
  // aim: 진행 방향을 확인한 포착. { k: 달리던 구간, to: 목적지 후보의 무게, head: 앞길 방위 }
  function sampleRoutes(src, isOut, D, near, trees = 14, per = 60, seed = 7, aim = null) {
    const r = rng(seed), W = new Float64Array(M), dst = [], R = []; for (let i = 0; i < N; i++) if (isOut[i] && D[i] < near && (!aim || r() < aim.to(i))) dst.push(i);
    if (!dst.length) return R; const k0 = aim && aim.k != null ? aim.k : -1, root = k0 < 0 ? src : to[k0], back = k0 < 0 ? undefined : edgeMin.get(to[k0] * N + from[k0]);
    // 8분 달린 뒤 앞길 쪽에 있는 경로를 많이, 되돌아간 경로는 드물게 남긴다
    const keeps = p => { if (!aim || aim.head == null) return true; let x = 0, v = root; for (const k of p) { x += w[k]; v = to[k]; if (x > 8) break; } return v === root || r() < Math.exp(2.2 * (Math.cos(bearing(root, v) - aim.head) - 1)); };
    for (let a = 0; a < trees; a++) {
      const kind = MIX ? a % 3 : 0, like = (kind === 2 ? HOT : [.8, .8, .9, 1, 1.1]).map(x => x * (.7 + .6 * r())), nm = Float64Array.from(g.names, () => .7 + .8 * r());
      for (let k = 0; k < M; k++) W[k] = w[k] * like[cls[k]] * nm[g.e[6 * k + 5]] + (kind === 1 ? shy(k) : 0); if (back !== undefined) W[back] += 15;   // 바로 유턴하는 일은 드물다
      const { via } = dijkstra([[root, 0]], 1, near * 2.5, W);
      for (let b = 0, n = 0; b < per * (aim ? 8 : 1) && n < per; b++) { const p = pathTo(via, dst[Math.floor(r() * dst.length)]); if (!p.length || !keeps(p)) continue; if (k0 >= 0 && src === from[k0]) p.unshift(k0); R.push(p); n++; }
    }
    return R;
  }
  const bearing = (a, b) => Math.atan2((lon[b] - lon[a]) * Math.cos(lat[a] * Math.PI / 180), lat[b] - lat[a]);
  // 유력 경로: 표본 경로가 많이 지나는 길목 3~5곳과 그 대표 경로
  function likely(cut, sh, R, raw) {                  // raw: 막지 못하는 경로까지 합쳐 100%로 본다
    const tot = raw ? 100 : sh.reduce((a, b) => a + b, 0) || 1, ord = cut.map((k, i) => [k, sh[i] / tot * 100]).sort((a, b) => b[1] - a[1]), res = []; let sum = 0;
    for (const [k, p] of ord) { if (res.length >= 5 || (res.length >= 3 && sum >= 75) || p < 2) break;
      const set = new Set(cut); let best = null, bt = INF; for (const path of R) { const i = path.findIndex(x => set.has(x)); if (i < 0 || path[i] !== k) continue; let t = 0; for (let j = 0; j < i; j++) t += w[path[j]]; if (t < bt) { bt = t; best = path.slice(0, i); } }
      if (!best) continue; const xy = []; for (const x of best) shape(x).forEach((q, i) => { if (i || !xy.length) xy.push(q); }); if (xy.length < 2) xy.push([lon[from[k]], lat[from[k]]], [lon[to[k]], lat[to[k]]]);
      res.push({ k, p, line: xy }); sum += p; }
    return { top: res, sum };
  }
  // 앞길에서 가장 먼저 만날 법한 차단 길목: 표본 경로가 처음 걸리는, 도주자보다 먼저 막는 길목 가운데 가장 많은 곳. t: 도주자가 가장 빨리 닿는 시각
  function meet(posts, R, D) {
    const ok = new Map(posts.filter(p => Math.min(p.arrive ?? INF, p.cop ? p.cop.arrive : INF) <= D[from[p.k]]).map(p => [p.k, 0])); for (const path of R) for (const k of path) if (ok.has(k)) { ok.set(k, ok.get(k) + 1); break; }
    let b = -1, m = 0; for (const [k, n] of ok) if (n > m) { m = n; b = k; } if (b < 0) return null; const d = describe(b); return { k: b, town: d.town, road: d.road, t: D[from[b]], pct: m / R.length * 100 };
  }
  const through = (k, R) => R.filter(p => p.includes(k)).length / Math.max(1, R.length) * 100;
  function shares(cut, R) {                           // 표본 경로가 포위망에서 처음 만나는 길목의 비율(%)
    const c = new Map(cut.map(k => [k, 0])); let n = 0;
    for (const p of R) for (const k of p) if (c.has(k)) { c.set(k, c.get(k) + 1); n++; break; }
    return cut.map(k => (c.get(k) + (cls[k] <= 1 ? .5 : cls[k] === 2 ? .3 : .1)) / Math.max(1, n) * 100);
  }

  // 도주자보다 2분 넘게 먼저 닿는 길목 가운데, 유력 경로를 가장 많이 그리고 가장 일찍 끊는 곳부터 고른다. army, car: [번호, 도착 시각표]
  // 경로 하나를 새로 끊으면 0.5점, 빨리 만날수록 1점까지 더 준다. 그래서 멀리서 이미 막은 경로도 앞에서 더 일찍 잡을 수 있으면 쉬는 팀을 보낸다
  // opt.t: 지금 시각. opt.holds: 이미 막고 있는 길목. 막는 데 쓸모 있는 팀은 6% 이상 더 나아질 때만 옮긴다. opt.few: 최대 개수
  function ahead(R, D, army, car, opt = {}) {
    const t = opt.t || 0, on = new Map(); R.forEach((path, i) => { for (const k of new Set(path)) { if (!on.has(k)) on.set(k, []); on.get(k).push(i); } });
    const val = k => 1 - .5 * Math.min(1, Math.max(0, D[from[k]] - t) / 60), top = new Float64Array(R.length), on2 = R.map(() => []), usedT = new Set(), usedC = new Set(), pick = [], ks = [...on.keys()], n = new Map(), atT = new Map(), atC = new Map();
    const best = i => { let m = 0; for (const h of on2[i]) if (h.v > m) m = h.v; top[i] = m; }, put = h => { h.v = val(h.k); for (const i of on.get(h.k) || []) { on2[i].push(h); if (h.v > top[i]) top[i] = h.v; } }, drop = h => { for (const i of on.get(h.k) || []) { on2[i].splice(on2[i].indexOf(h), 1); best(i); } };
    for (const h0 of opt.holds || []) { const h = { ...h0 }; put(h); if (h.x >= 0) atT.set(h.x, h); else if (h.c >= 0) atC.set(h.c, h); }
    const loss = h => { if (!h) return 0; let c = 0; for (const i of on.get(h.k) || []) if (top[i] === h.v) { let m = 0; for (const q of on2[i]) if (q !== h && q.v > m) m = q.v; c += h.v - m; } return c + R.length * (c > R.length * .02 ? .06 : .01); }, floor = Math.max(2, R.length * .008);
    while (pick.length < (opt.few || 60)) {
      for (const k of ks) { const v = val(k); let c = 0; for (const i of on.get(k)) if (v > top[i]) c += v - top[i]; n.set(k, c); }
      const lt = new Map(army.filter(([i]) => !usedT.has(i)).map(([i]) => [i, loss(atT.get(i))])), lc = new Map(car.filter(([i]) => !usedC.has(i)).map(([i]) => [i, loss(atC.get(i))]));
      const ord = ks.filter(k => n.get(k) >= floor).sort((a, b) => n.get(b) - n.get(a) || cls[a] - cls[b] || D[from[a]] - D[from[b]]); let got = null, net = floor - 1e-9;
      for (const k of ord) { if (n.get(k) <= net) break; const v = from[k], due = D[v] - 2; let m = net, a = INF, x = -1, c = -1;
        for (const [i, X] of army) if (lt.has(i) && X[v] <= due) { const g = n.get(k) - lt.get(i); if (g > m || (g === m && x >= 0 && X[v] < a)) { m = g; a = X[v]; x = i; } }
        if (x < 0) for (const [i, X] of car) if (lc.has(i) && X[v] <= due) { const g = n.get(k) - lc.get(i); if (g > m || (g === m && c >= 0 && X[v] < a)) { m = g; a = X[v]; c = i; } }
        if (x >= 0 || c >= 0) { net = m; got = { k, a, x, c }; } }
      if (!got) break; const h = got.x >= 0 ? atT.get(got.x) : atC.get(got.c); if (h) drop(h);
      if (got.x >= 0) { usedT.add(got.x); atT.delete(got.x); } else { usedC.add(got.c); atC.delete(got.c); } put(got); pick.push(got);
    }
    return pick;
  }

  // 팀-길목 배정. cost[팀][길목] = 도착 시각, due[길목] = 시한. 중요한 길목부터 제시간 팀을 찾고, 남은 길목에는 늦더라도 가장 빠른 팀을 보낸다
  function assign(cost, due, weight, quick) {
    const P = due.length, T = cost.length, order = [...Array(P).keys()].sort((a, b) => weight[b] - weight[a]);
    const ofP = new Int32Array(P).fill(-1), ofT = new Int32Array(T).fill(-1);
    const grow = (p, seen) => { const c = []; for (let t = 0; t < T; t++) if (!seen[t] && cost[t][p] <= due[p]) c.push(t); c.sort((a, b) => cost[a][p] - cost[b][p]);
      for (const t of c) if (ofT[t] < 0 && !seen[t]) { seen[t] = 1; ofT[t] = p; ofP[p] = t; return true; }
      for (const t of c) { if (seen[t]) continue; seen[t] = 1; if (grow(ofT[t], seen)) { ofT[t] = p; ofP[p] = t; return true; } } return false; };
    for (const p of order) grow(p, new Uint8Array(T));
    for (const p of order) if (ofP[p] < 0) { let b = -1; for (let t = 0; t < T; t++) if (ofT[t] < 0 && cost[t][p] < INF && (b < 0 || cost[t][p] < cost[b][p])) b = t; if (b >= 0) { ofP[p] = b; ofT[b] = p; } }
    for (let go = 1, n = 0; go && n < (quick ? 0 : 30); n++) {      // 서로 바꾸면 이동이 줄어드는 짝을 바꾼다
      go = 0;
      for (let a = 0; a < P; a++) if (ofP[a] >= 0) {
        for (let t = 0; t < T; t++) if (ofT[t] < 0 && cost[t][a] < cost[ofP[a]][a] - .01) { ofT[ofP[a]] = -1; ofP[a] = t; ofT[t] = a; go = 1; }
        for (let b = a + 1; b < P; b++) if (ofP[b] >= 0) { const s = ofP[a], t = ofP[b], late = (x, y) => Math.max(0, x - due[y]) * 50 + x;
          if (late(cost[t][a], a) + late(cost[s][b], b) < late(cost[s][a], a) + late(cost[t][b], b) - .01) { ofP[a] = t; ofP[b] = s; ofT[t] = a; ofT[s] = b; go = 1; } }
      }
    }
    return ofP;
  }

  const DIR = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"], CLS = ["고속도로", "국도", "주요 도로", "지방도", "일반 도로"];
  function describe(k) {
    const la = lat[from[k]], lo = lon[from[k]]; let t = null, a = INF, c = null, b = INF;
    for (const p of places.towns) { const d = dist(la, lo, p[1], p[2]); if (d < a) { a = d; t = p; } }
    for (const p of places.police.slice(0, 48)) { const d = dist(la, lo, p[1], p[2]); if (d < b) { b = d; c = p; } }
    const an = Math.atan2((lo - c[2]) * Math.cos(la * Math.PI / 180), la - c[1]) * 180 / Math.PI;
    let road = g.names[g.e[6 * k + 5]] || CLS[cls[k]]; if (/^[\d;]+$/.test(road)) road = road.split(";")[0] + "번 " + (cls[k] <= 1 ? "국도" : "도로");
    return { town: t[0], ref: `${c[0]} ${DIR[Math.round((an + 360) / 45) % 8]}쪽 ${Math.max(1, Math.round(b))}km`, road, lat: la, lon: lo, cls: cls[k] };
  }
  function guess(via, v) { let a = 0, b = 0; for (const k of pathTo(via, v)) { a += wa[k]; if (!live[k]) b += wa[k]; } return a > 0 && b / a > .4; }   // 이동 시간의 40% 넘게 측정값이 없으면 추정
  const flip = new Map(); for (let k = 0; k < M; k++) if (Array.isArray(g.g[k])) flip.set(from[k] * N + to[k], k);
  function shape(k) {                                 // 구간의 좌표열 [경도, 위도]
    let m = g.g[k], r = false; if (!Array.isArray(m)) { m = g.g[flip.get(to[k] * N + from[k])] || []; r = true; }
    const p = []; for (let i = 0; i < m.length; i += 2) p.push([m[i + 1] / 1e4, m[i] / 1e4]); if (r) p.reverse();
    return [[lon[from[k]], lat[from[k]]], ...p, [lon[to[k]], lat[to[k]]]];
  }
  function leg(via, D, v) {                           // 이동 경로: 좌표열, 각 점의 시각, 교차로 시각
    const e = pathTo(via, v), xy = [], at = [], nodes = [[e.length ? from[e[0]] : v, D[e.length ? from[e[0]] : v]]];
    for (const k of e) { const s = shape(k), a = D[from[k]], b = D[to[k]]; s.forEach((q, i) => { if (i || !xy.length) { xy.push(q); at.push(a + (b - a) * i / (s.length - 1)); } }); nodes.push([to[k], b]); }
    if (!e.length) { xy.push([lon[v], lat[v]]); at.push(D[v]); }
    return { xy, at, nodes };
  }

  // 차량 도달 시각. 역에 먼저 닿으면 열차로 간 역에서 다시 이어진다
  const hubNode = places.hubs.map(h => nearest(h[2], h[3])), stationOf = new Map(places.hubs.map((h, i) => [h[1], i]).filter((_, i) => places.hubs[i][0] === "역"));
  function train(D, wait) {
    const T = new Map(); for (const [n, i] of stationOf) T.set(n, D[hubNode[i]] + wait);
    for (let i = 0; i < 40; i++) { let c = 0; for (const [a, b, m] of places.rail) for (const [x, y] of [[a, b], [b, a]]) if (T.get(x) + m < T.get(y)) { T.set(y, T.get(x) + m); c = 1; } if (!c) break; }
    return T;
  }
  // 이동수단별로 t분 뒤 가장 멀리 간 거리(km). 버스는 터미널 승차 10분 뒤 출발, 속도 85%. 배는 승선 15분, 시속 28km. 도보 시속 5km
  function modes(src, D, T, gap, fug) {
    const la = lat[src], lo = lon[src], far = (X, t) => { let m = 0; for (let i = 0; i < N; i++) if (X[i] <= t) m = Math.max(m, dist(la, lo, lat[i], lon[i])); return m; };
    const seeds = places.hubs.flatMap((h, i) => h[0] === "터미널" && D[hubNode[i]] < 90 ? [[hubNode[i], D[hubNode[i]] + 10]] : []);
    const B = seeds.length ? dijkstra(seeds, .85, 130).D : new Float64Array(N).fill(INF);
    return [10, 30, 60].map(t => {
      let rail = 0, ship = 0;
      for (const [n, i] of stationOf) if (T.get(n) <= t && T.get(n) < D[hubNode[i]] + 9.9) rail = Math.max(rail, dist(la, lo, places.hubs[i][2], places.hubs[i][3]));
      places.hubs.forEach((h, i) => { const s = t - D[hubNode[i]] - 15; if (h[0] === "항구" && s > 0) ship = Math.max(ship, dist(la, lo, h[2], h[3]) + s / 60 * 28); });
      return { t, car: far(D, t), bus: far(B, t), rail, ship, foot: (t + gap) / 60 * 5 };
    });
  }

  // 도달 시각 격자 (등시간선용). 도로에서 1.5km 까지는 작은 길로 시속 20km, 그 밖은 차에서 내려 도보 시속 5km
  const GX = 260, GY = 236, X0 = 125.7, Y0 = 34.05, SX = 4 / GX, SY = 3.25 / GY;
  function grid(D, max = 150) {
    const G = new Float32Array(GX * GY).fill(999), R = 3;
    for (let i = 0; i < N; i++) {
      if (D[i] > max) continue; const cx = (lon[i] - X0) / SX, cy = (lat[i] - Y0) / SY, x0 = Math.round(cx), y0 = Math.round(cy);
      for (let y = Math.max(0, y0 - R); y <= Math.min(GY - 1, y0 + R); y++) for (let x = Math.max(0, x0 - R); x <= Math.min(GX - 1, x0 + R); x++) {
        const d = Math.hypot((x - cx) * SX * 91, (y - cy) * SY * 111), t = D[i] + Math.min(d, 1.5) * 3 + Math.max(0, d - 1.5) * 12, j = y * GX + x; if (t < G[j]) G[j] = t; }
    }
    return G;
  }

  // 포위망 안쪽이면 +, 바깥이면 - 인 격자. 0 인 선이 포위망 테두리다
  function area(side) {
    const A = new Float32Array(GX * GY), R = 3;
    for (let i = 0; i < N; i++) { const cx = (lon[i] - X0) / SX, cy = (lat[i] - Y0) / SY, x0 = Math.round(cx), y0 = Math.round(cy), s = side[i] ? 1 : -1;
      for (let y = Math.max(0, y0 - R); y <= Math.min(GY - 1, y0 + R); y++) for (let x = Math.max(0, x0 - R); x <= Math.min(GX - 1, x0 + R); x++) A[y * GX + x] += s / (.3 + (x - cx) ** 2 + (y - cy) ** 2) ** 2; }
    for (let i = 0; i < A.length; i++) A[i] = A[i] === 0 ? -.2 : Math.max(-1, Math.min(1, A[i])); return A;
  }
  function congestion() {                              // 큰길의 정체: 평소 속도의 40% 미만 정체, 65% 미만 서행
    const J = [], W = []; for (let k = 0; k < M; k++) if (live[k] && cls[k] <= 3) { const q = live[k] / (km[k] / base[k] * 60); if (q < .4) J.push(shape(k)); else if (q < .65 && cls[k] <= 2) W.push(shape(k)); } return { jam: J, slow: W };
  }
  function roads() {                                  // 위성사진이 안 열릴 때 쓰는 큰길 바탕
    const F = []; for (let k = 0; k < M; k++) if (cls[k] <= 2 && Array.isArray(g.g[k])) F.push(shape(k)); return { type: "MultiLineString", coordinates: F };
  }

  // ───────── 좁은 길(골목길·농로) ─────────
  const L = nar && (() => {
    const n = nar.n.length / 2, m = nar.e.length / 4, head = new Int32Array(n + 1), adj = new Int32Array(2 * m), at = nar.at;
    for (let i = 0; i < m; i++) { head[nar.e[4 * i] + 1]++; head[nar.e[4 * i + 1] + 1]++; } for (let i = 0; i < n; i++) head[i + 1] += head[i];
    const p = head.slice(); for (let i = 0; i < m; i++) { adj[p[nar.e[4 * i]]++] = 2 * i; adj[p[nar.e[4 * i + 1]]++] = 2 * i + 1; }
    const a = new Int32Array(n).fill(-1), b = new Int32Array(n), f = new Float32Array(n); for (let i = 0; i < at.length; i += 4) { a[at[i]] = at[i + 1]; b[at[i]] = at[i + 2]; f[at[i]] = at[i + 3] / 1000; }
    return { n, m, head, adj, a, b, f, other: h => nar.e[4 * (h >> 1) + (h & 1 ? 0 : 1)], min: i => nar.e[4 * i + 2] / 1000 / (nar.e[4 * i + 3] ? 15 : 25) * 60, la: i => nar.n[2 * i] / 1e5, lo: i => nar.n[2 * i + 1] / 1e5 };
  })();
  const inBox = (la, lo) => !!nar && la > nar.box[0] && la < nar.box[2] && lo > nar.box[1] && lo < nar.box[3];
  const edgeMin = new Map(); for (let k = 0; k < M; k++) edgeMin.set(from[k] * N + to[k], k);
  function atMain(X, W, sp, i) {                       // 큰길 접점 i 의 시각: 양쪽 교차로에서 온다
    const a = L.a[i], b = L.b[i]; if (a === b) return X[a]; const p = edgeMin.get(a * N + b), q = edgeMin.get(b * N + a);
    return Math.min(p === undefined ? INF : X[a] + W[p] / sp * L.f[i], q === undefined ? INF : X[b] + W[q] / sp * (1 - L.f[i]));
  }
  function spread(seed) {                              // 좁은 길 안에서의 최단 시간. seed: 교차점별 시작 시각
    const D = seed.slice(), Q = []; let n = 0; const push = (t, v) => { let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (Q[p][0] <= t) break; Q[i] = Q[p]; i = p; } Q[i] = [t, v]; };
    for (let i = 0; i < L.n; i++) if (D[i] < INF) push(D[i], i);
    while (n) { const [d, u] = Q[0], x = Q[--n]; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && Q[c + 1][0] < Q[c][0]) c++; if (Q[c][0] >= x[0]) break; Q[i] = Q[c]; i = c; } Q[i] = x; }
      if (d > D[u]) continue; for (let p = L.head[u]; p < L.head[u + 1]; p++) { const h = L.adj[p], v = L.other(h), t = d + L.min(h >> 1); if (t < D[v]) { D[v] = t; push(t, v); } } }
    return D;
  }
  // 좁은 길을 지름길로 쓰는 도주까지 넣은 도달 시각
  function withNarrow(D, sp, t) {
    if (!L) return D; const s = new Float64Array(L.n).fill(INF); for (let i = 0; i < L.n; i++) if (L.a[i] >= 0) { const x = atMain(D, w, sp, i); if (x < t + 60) s[i] = x; }
    const X = spread(s), seeds = []; for (let i = 0; i < L.n; i++) if (L.a[i] >= 0 && X[i] < INF) { const a = L.a[i], b = L.b[i], p = edgeMin.get(a * N + b), q = edgeMin.get(b * N + a);
      const ta = X[i] + (a === b ? 0 : q === undefined ? INF : w[q] / sp * L.f[i]), tb = X[i] + (a === b ? 0 : p === undefined ? INF : w[p] / sp * (1 - L.f[i])); if (ta < D[a] - 1e-6) seeds.push([a, ta]); if (tb < D[b] - 1e-6) seeds.push([b, tb]); }
    if (!seeds.length) return D; const E = dijkstra(seeds, sp).D; return E.map((x, i) => Math.min(x, D[i]));
  }
  // 큰길 포위망을 비켜 가는 좁은 길을 찾아 최소 지점에서 끊는다. 큰길 길목 250m 안은 그 팀이 함께 막는 것으로 본다
  function narrowCut(side, posts, early) {                // early[i]: 그 지점에서 우리가 도주자보다 먼저 닿는가
    const kind = new Int8Array(L.n), shut = new Uint8Array(L.n);                                   // 1 안쪽 접점, 2 바깥 접점
    for (let i = 0; i < L.n; i++) if (L.a[i] >= 0) kind[i] = side[L.a[i]] && side[L.b[i]] ? 1 : 2;
    for (let i = 0; i < L.n; i++) for (const p of posts) if (Math.abs(p.lat - L.la(i)) < .0023 && Math.abs(p.lon - L.lo(i)) < .0028) { shut[i] = 1; break; }
    const f = new Int16Array(2 * L.m), lv = new Int32Array(L.n), q = new Int32Array(L.n), it = new Int32Array(L.n), cap = h => !early || early[L.other(h ^ 1)] ? 1 : 6, ok = h => f[h] < cap(h) && !shut[L.other(h)];   // f: 방향별 흐름(-1~1)
    const S0 = []; for (let i = 0; i < L.n; i++) if (kind[i] === 1 && !shut[i]) S0.push(i);
    for (;;) {
      lv.fill(-1); let h = 0, t = 0, hit = false; for (const s of S0) { lv[s] = 0; q[t++] = s; }
      while (h < t) { const u = q[h++]; if (kind[u] === 2) { hit = true; continue; } for (let p = L.head[u]; p < L.head[u + 1]; p++) { const e = L.adj[p], v = L.other(e); if (lv[v] < 0 && ok(e)) { lv[v] = lv[u] + 1; q[t++] = v; } } }
      if (!hit) break; for (let i = 0; i < L.n; i++) it[i] = L.head[i];
      for (const s of S0) for (;;) { const st = []; let u = s, ok2 = false;
        for (;;) { if (kind[u] === 2) { ok2 = true; break; } if (it[u] >= L.head[u + 1]) { lv[u] = -1; if (!st.length) break; u = st.pop()[0]; it[u]++; continue; }
          const e = L.adj[it[u]], v = L.other(e); if (ok(e) && lv[v] === lv[u] + 1) { st.push([u, e]); u = v; } else it[u]++; }
        if (!ok2) break; for (const [, e] of st) { f[e]++; f[e ^ 1]--; } }
    }
    // 바깥쪽에 가장 가까운 절단을 쓴다: 큰길에서 다가가기 쉽고 도주자가 닿기까지 시간이 길다
    const T = new Uint8Array(L.n), Q = []; for (let i = 0; i < L.n; i++) if (kind[i] === 2 && !shut[i]) { T[i] = 1; Q.push(i); }
    while (Q.length) { const v = Q.pop(); for (let p = L.head[v]; p < L.head[v + 1]; p++) { const e = L.adj[p] ^ 1, u = L.other(L.adj[p]); if (!T[u] && !shut[u] && f[e] < cap(e)) { T[u] = 1; Q.push(u); } } }
    const cut = []; for (let e = 0; e < 2 * L.m; e++) { const u = L.other(e ^ 1), v = L.other(e); if (!T[u] && T[v] && !shut[u]) cut.push([u, v, e]); }
    return cut;
  }
  // 좁은 길 배치. 가까운(400m) 길은 한 팀이 맡고, 경찰이 먼저, 경찰이 늦으면 남는 군 팀이 간다
  function blockNarrow(side, posts, D, t, cops, copD, teams, armD, src) {
    if (!L || !inBox(lat[src], lon[src])) return { list: null, moved: [] };
    const known = !!D; let foe = null;
    if (known) { const s = new Float64Array(L.n).fill(INF); for (let i = 0; i < L.n; i++) if (L.a[i] >= 0) s[i] = atMain(D, w, S.o.fug, i); foe = spread(s); }
    const quick = new Float64Array(N).fill(INF), done = new Set(), use = X => { if (X && !done.has(X)) { done.add(X); for (let v = 0; v < N; v++) if (X[v] < quick[v]) quick[v] = X[v]; } };
    cops.forEach((_, i) => use(copD(i))); teams.forEach(i => use(armD(i))); const s0 = new Float64Array(L.n).fill(INF); for (let i = 0; i < L.n; i++) if (L.a[i] >= 0) s0[i] = atMain(quick, wa, 1, i);
    const we = spread(s0), cut = narrowCut(side, posts, we.map((x, i) => x <= (known ? foe[i] : t + 60) - .5 ? 1 : 0));
    const spots = []; for (const c of cut) { const la = L.la(c[0]), lo = L.lo(c[0]), s = spots.find(x => dist(la, lo, x.lat, x.lon) < .4); if (s) s.cut.push(c); else spots.push({ lat: la, lon: lo, cut: [c] }); }
    // 큰길 접점까지 차로 가고 거기서 길목까지는 좁은 길로 들어간다
        const link = spots.map(s => { const v = s.cut[0][1], seen = new Map([[v, 0]]), q = [v], r = []; while (q.length && r.length < 12 && seen.size < 600) { q.sort((a, b) => seen.get(a) - seen.get(b)); const u = q.shift(); if (L.a[u] >= 0) r.push([u, seen.get(u)]); for (let p = L.head[u]; p < L.head[u + 1]; p++) { const h = L.adj[p], x = L.other(h), d = seen.get(u) + L.min(h >> 1); if (!(seen.get(x) <= d)) { if (!seen.has(x)) q.push(x); seen.set(x, d); } } } return r; });
    const time = (X, i) => { let m = INF; for (const [u, d] of link[i]) m = Math.min(m, atMain(X, wa, 1, u) + d); return m; };
    const bestLink = (X, j) => link[j].reduce((m, l) => atMain(X, wa, 1, l[0]) + l[1] < atMain(X, wa, 1, m[0]) + m[1] ? l : m)[0];
    const due = spots.map((s, i) => known ? Math.min(...s.cut.map(c => foe[c[0]])) : t + 60), wt = due.map(x => -x);
    const free = cops.map((_, i) => i), C = free.map(i => spots.map((_, j) => copD(i) ? time(copD(i), j) : INF)), a = assign(C, due, wt, true), left = [];
    spots.forEach((s, j) => { const i = a[j]; s.due = due[j]; s.track = s.cut.every(c => nar.e[4 * (c[2] >> 1) + 3]); s.lines = s.cut.map(c => { const e = c[2] >> 1, m = nar.g[e], x = [[L.lo(nar.e[4 * e]), L.la(nar.e[4 * e])]]; for (let z = 0; z < m.length; z += 2) x.push([m[z + 1] / 1e5, m[z] / 1e5]); x.push([L.lo(nar.e[4 * e + 1]), L.la(nar.e[4 * e + 1])]); return x; });
      if (i >= 0 && C[i][j] <= due[j]) Object.assign(s, { who: "경찰 " + cops[i].id, arrive: C[i][j], cop: i }); else left.push(j); });
    const A = teams.map(i => left.map(j => armD(i) ? time(armD(i), j) : INF)), b = assign(A, left.map(j => due[j]), left.map(j => wt[j]), true), moved = [];
    left.forEach((j, z) => { const i = b[z], s = spots[j]; if (i >= 0 && A[i][z] <= due[j]) { Object.assign(s, { arrive: A[i][z], team: teams[i] }); moved.push({ team: teams[i], node: L.a[bestLink(armD(teams[i]), j)], arrive: A[i][z] }); } else { const k = a[j]; Object.assign(s, { who: k >= 0 && C[k][j] < INF ? "경찰 " + cops[k].id : null, arrive: k >= 0 && C[k][j] < INF ? C[k][j] : null, cop: k >= 0 ? k : undefined }); } });
    for (const s of spots) { s.ok = s.arrive != null && s.arrive <= s.due; let q = null, m = INF; for (const p of places.towns) { const d = dist(s.lat, s.lon, p[1], p[2]); if (d < m) { m = d; q = p[0]; } } s.town = q; s.road = s.track ? "농로" : "골목길"; s.ways = s.cut.length; s.at = L.a[link[spots.indexOf(s)][0]?.[0]] ?? -1; s.edges = s.cut.map(c => c.slice(0, 2)); delete s.cut; }
    return { list: spots.sort((x, y) => x.ok - y.ok || x.due - y.due), moved };
  }

  // ───────── 첫 포위망 ─────────
  let S = null;                                       // 현재 상황
  const units0 = places.units.map(u => ({ name: u[0], lat: u[1], lon: u[2], node: nearest(u[1], u[2]) }));
  const police0 = places.police.map(p => ({ name: p[0], lat: p[1], lon: p[2], node: nearest(p[1], p[2]) })); let units = units0, police = police0;
  // ───────── 훈련 전: 부대를 어디에 대기시키면 가장 많이, 일찍 막는가 ─────────
  // 흐름 차단 위치 문제(Berman 외 1992)를 욕심쟁이로 푼다. 부대를 하나씩, 남은 도주 경로를 가장 많이 끊는 자리에 놓는다
  // sites: 지킬 곳 [{lat, lon}], list: 부대 [{name, lat, lon, teams, prep}]. 이름과 팀 수는 그대로 두고 자리만 새로 고른다
  function standby(o, sites, list) {
    const src = sites.map(p => nearest(p.lat, p.lon)), Ds = src.map(v => dijkstra([[v, -o.gap]], o.fug).D), Rs = src.map((v, j) => sampleRoutes(v, outside(Ds[j], 100), Ds[j], 140, 12, 25, 31 + j)); if (Rs.some(R => !R.length)) return { fail: true, why: "이 위치에서는 도주 경로를 만들 수 없습니다. 다른 위치를 고르세요." };
    // 후보: 경로가 많이 지나는 교차로를 5km 간격으로
    const flow = new Float64Array(N); Rs.forEach((R, j) => R.forEach(p => { for (const k of p) if (Ds[j][from[k]] < 100) flow[from[k]] += 1 / R.length; })); const cand = []; for (const v of Array.from({ length: N }, (_, i) => i).filter(i => flow[i] > 0 && core[i]).sort((a, b) => flow[b] - flow[a])) { if (cand.length >= 110) break; if (cand.every(c => dist(lat[c], lon[c], lat[v], lon[v]) > 5)) cand.push(v); }
    const run = new Map(cand.map(v => [v, dijkstra([[v, 0]], o.arm, 90, wa).D])), gain = (d) => 1 - .5 * Math.min(1, Math.max(0, d) / 90);   // 같은 비율이면 일찍 막는 곳
    const best = Rs.map(R => new Float64Array(R.length)), order = list.map((u, i) => i).sort((a, b) => list[b].teams - list[a].teams), put = [], taken = new Map();
    const tryAt = (v, u) => { const X = run.get(v); let sum = 0; const news = []; Rs.forEach((R, j) => { const D = Ds[j], cur = best[j].slice(); for (let n = 0; n < u.teams; n++) { const g = new Map(); R.forEach((p, r) => { for (const k of p) { const f = from[k]; if (X[f] + u.prep > D[f] - 1) continue; const d = gain(D[f]) - cur[r]; if (d > 0) g.set(k, (g.get(k) || 0) + d); } }); let b = -1, m = 0; for (const [k, x] of g) if (x > m) { m = x; b = k; } if (b < 0) break; sum += m / R.length; const q = gain(D[from[b]]); R.forEach((p, r) => { if (cur[r] < q && p.includes(b)) cur[r] = q; }); } news.push(cur); }); return { sum, news }; };
    let top = null; for (const i of order) { const u = list[i], key = u.teams + "|" + u.prep; let b = null;                       // 게으른 욕심쟁이: 이득은 줄기만 하므로 앞서 구한 값이 큰 후보부터 다시 센다
      if (!top || top.key !== key) top = { key, L: cand.map(v => [v, INF]) }; for (;;) { top.L.sort((p, q) => q[1] - p[1]); const [v, old] = top.L[0]; if (b && b.v === v) break; const x = tryAt(v, u); top.L[0][1] = x.sum; if (!b || x.sum > b.x.sum) b = { v, x }; if (top.L[1] === undefined || b.x.sum >= Math.max(...top.L.filter(q => q[0] !== b.v).map(q => q[1])) - 1e-9) break; }
      b.x.news.forEach((c, j) => { best[j] = c; }); put.push([i, b.v]); }
    // 팀 수와 준비시간이 같은 부대끼리는 지금 있는 곳에서 덜 움직이도록 바꿔 맡는다
    const seat = new Map(put); for (let turn = 0, more = true; more && turn < 20; turn++) { more = false; for (const a of seat.keys()) for (const b of seat.keys()) { if (a >= b || list[a].teams !== list[b].teams || list[a].prep !== list[b].prep) continue; const d = (i, v) => dist(list[i].lat, list[i].lon, lat[v], lon[v]), p = seat.get(a), q = seat.get(b); if (d(a, q) + d(b, p) < d(a, p) + d(b, q) - .1) { seat.set(a, q); seat.set(b, p); more = true; } } }
    return { units: list.map((u, i) => { const v = seat.get(i), k = out1(v); return { ...u, lat: lat[v], lon: lon[v], town: describe(k).town, road: describe(k).road }; }) };
  }
  // 부대 자리를 견준다: 성향이 다른 가상 도주자들을 처음 명령만으로(CCTV 포착 없이) 몇 %, 평균 몇 분에 막는가
  function trial(o, sites, list) {
    let all = 0, got = 0, sum = 0; const each = [];
    for (const p of sites) { const r = start({ ...o, ...p, units: list }); if (r.fail) return r; const at = new Map(r.posts.map(q => [q.k, q.team === null ? INF : q.arrive])); let a = 0, g = 0;
      for (const m of [false, true, "cool", "hot"]) for (let n = 0; n < 9; n++) { const f = runaway(9001 + n * 7919, m, true); if (f.fail) continue; a++; const h = f.edges.find(([k, t]) => at.get(k) <= t); if (h) { g++; sum += h[1]; } } all += a; got += g; each.push(g / Math.max(1, a) * 100); }
    return { pct: got / Math.max(1, all) * 100, t: got ? sum / got : null, each };
  }
  const out1 = v => { let b = -1; for (let k = 0; k < M; k++) if (from[k] === v && (b < 0 || cls[k] < cls[b])) b = k; return b; };
  function post(k, x) { const d = describe(k), s = shape(k); return { k, ...d, line: s, ...x }; }

  function start(o) {
    // o.units, o.police 가 있으면 입력한 실제 명단을, 없으면 가상 명단을 쓴다. o.issued: 발견 뒤 명령을 내린 시각(분)
    const at = o.issued || 0, seat = (u, n) => ({ ...u, node: nearest(u.lat, u.lon), n });
    units = o.units ? o.units.map(u => seat(u, u.teams)) : units0.map((u, i) => ({ ...u, prep: o.prep, n: Math.floor(o.teams / units0.length) + (i < o.teams % units0.length ? 1 : 0) }));
    police = o.police ? o.police.map(p => seat(p, p.cars)) : police0.map((p, i) => ({ ...p, prep: o.pprep, n: i < 48 ? o.cops : 1 }));
    const far = (o.units || []).concat(o.police || []).find(u => { const v = nearest(u.lat, u.lon); return dist(u.lat, u.lon, lat[v], lon[v]) > 5; });
    if (far) return { fail: true, why: `"${far.name}" 좌표가 도로에서 5km 넘게 떨어져 있습니다. 좌표를 확인하세요.` };
    const src = nearest(o.lat, o.lon), GOAL = 60, fug = o.fug, arm = o.arm;
    let D = dijkstra([[src, -o.gap]], fug).D; const T = train(D, 10);
    const isS = Uint8Array.from(D, d => d < GOAL ? 1 : 0);
    // 부대별 이동 (준비시간 뒤 출발)
    const run = units.map(u => dijkstra([[u.node, at + u.prep]], arm, 260, wa)), first = new Float64Array(N).fill(INF);
    for (const r of run) for (let i = 0; i < N; i++) if (r.D[i] < first[i]) first[i] = r.D[i];
    const teams = []; for (let j = 0, more = true; more; j++) { more = false; units.forEach((u, i) => { if (j < u.n) { more = true; teams.push({ id: `${u.name}-${j + 1}`, unit: i, legs: [] }); } }); }
    const R = sampleRoutes(src, outside(D, GOAL), D, 110), slow = new Set(); let cut = null, sh, ofP, score = INF;
    for (let turn = 0; turn < 6; turn++) {              // 늦는 길목은 비싸게 매겨 다시 자르고, 필요 팀과 늦는 팀이 가장 적은 안을 쓴다
      let c = null; const price = k => D[from[k]] < GOAL ? BIG : first[from[k]] > GOAL ? 26 : slow.has(k) ? 20 : 10;
      for (const band of [30, 45, 60, 90]) if ((c = minCut(isS, outside(D, GOAL + band), price))) break;
      if (!c) break;
      const s1 = shares(c.cut, R), cost = teams.map(t => c.cut.map(k => run[t.unit].D[from[k]])), a = assign(cost, c.cut.map(() => GOAL), s1);
      let n = 0, was = slow.size; c.cut.forEach((k, i) => { if (a[i] < 0 || cost[a[i]][i] > GOAL) { n++; slow.add(k); } });
      if (c.cut.length + 2 * n < score) { score = c.cut.length + 2 * n; cut = c; sh = s1; ofP = a; } if (!n || slow.size === was) break;
    }
    if (!cut) return { fail: true, why: "이 위치에서는 60분 범위를 둘러쌀 수 없습니다. 다른 위치를 고르세요." };
    let partial = null, posts = cut.cut.map((k, i) => post(k, { share: sh[i], due: GOAL, enemy: D[from[k]], team: ofP[i] >= 0 ? ofP[i] : null, arrive: ofP[i] >= 0 ? run[teams[ofP[i]].unit].D[from[k]] : null, depart: ofP[i] >= 0 ? at + units[teams[ofP[i]].unit].prep : null, est: ofP[i] >= 0 && guess(run[teams[ofP[i]].unit].via, from[k]) }));
    // 경찰: 역·터미널·항구 → 가까운 길목 → 군이 늦거나 빈 길목 순서
    const cops = police.flatMap((p, i) => Array.from({ length: p.n }, (_, j) => ({ id: `${p.name} ${j + 1}`, st: i, busy: false })));
    const prun = police.map(p => dijkstra([[p.node, at + p.prep]], SIREN, at + 60, wa));
    const call = (v, due) => { let b = null, a = due; for (const c of cops) if (!c.busy && prun[c.st].D[v] <= a) { a = prun[c.st].D[v]; b = c; } return b && { c: b, a }; };
    const board = { 역: 10, 터미널: 10, 항구: 15 };
    const hubs = places.hubs.map((h, i) => ({ kind: h[0], name: h[1], lat: h[2], lon: h[3], node: hubNode[i], enemy: D[hubNode[i]], due: D[hubNode[i]] + board[h[0]] })).filter(h => h.enemy < GOAL).sort((a, b) => a.enemy - b.enemy);
    for (const h of hubs) { const c = call(h.node, 90) || call(h.node, INF); h.team = c ? c.c.id : null; h.arrive = c ? c.a : null; if (c) c.c.busy = true; h.ok = !!c && c.a <= h.due; }
    const pf = new Float64Array(N).fill(INF); cops.forEach(c => { if (!c.busy) { const X = prun[c.st].D; for (let i = 0; i < N; i++) if (X[i] < pf[i]) pf[i] = X[i]; } });
    const early = [], left = new Set(R.keys()), on = new Map(); R.forEach((p, i) => { for (const k of p) if (D[from[k]] < GOAL && pf[from[k]] <= D[from[k]]) { if (!on.has(k)) on.set(k, []); on.get(k).push(i); } });
    while (early.length < o.inner && on.size) {
      let b = -1, n = 0; for (const [k, l] of on) { let c = 0; for (const i of l) if (left.has(i)) c++; if (c > n) { n = c; b = k; } } if (n < 3) break;
      const c = call(from[b], D[from[b]]); if (!c) { on.delete(b); continue; }
      c.c.busy = true; for (const i of on.get(b)) left.delete(i); on.delete(b); early.push(post(b, { team: c.c.id, arrive: c.a, enemy: D[from[b]], share: n / R.length * 100 }));
    }
    for (const p of [...posts].sort((a, b) => b.share - a.share)) if (p.arrive === null || p.arrive > p.due) { const c = call(from[p.k], p.enemy); if (c) { c.c.busy = true; p.cop = { id: c.c.id, arrive: c.a }; } }
    // 경찰까지 더해도 둘러쌀 수 없으면, 도주자보다 먼저 닿는 길목 가운데 유력 경로를 가장 많이 끊는 곳을 막는다
    const need0 = posts.length, inTime = p => Math.min(p.arrive ?? INF, p.cop ? p.cop.arrive : INF) <= p.enemy;
    if (!posts.every(inTime)) {
      const R2 = sampleRoutes(src, outside(D, 120), D, 150, 10, 60), hit = ps => R2.length ? R2.filter(path => path.some(k => ps.has(k))).length / R2.length * 100 : 0;
      const a = hit(new Set(posts.filter(inTime).map(p => p.k))), free = () => posts.forEach(p => { if (p.cop) cops.find(c => c.id === p.cop.id).busy = false; });
      const pick = ahead(R2, D, teams.map((x, i) => [i, run[x.unit].D]), cops.map((c, i) => [i, prun[c.st].D]).filter(([i]) => !cops[i].busy || posts.some(p => p.cop && p.cop.id === cops[i].id)), { t: 0 }), b = hit(new Set(pick.map(p => p.k)));
      if (pick.length && b > a + 5) { free(); posts = pick.map(({ k, a, x, c }) => { if (c >= 0) cops[c].busy = true; return post(k, { share: 0, due: D[from[k]], enemy: D[from[k]], team: x >= 0 ? x : null, arrive: x >= 0 ? a : null, cop: c >= 0 ? { id: cops[c].id, arrive: a } : undefined, depart: x >= 0 ? at + units[teams[x].unit].prep : null, est: x >= 0 && guess(run[teams[x].unit].via, from[k]) }); }); partial = { pct: b, fresh: pick.length }; }
      else if (a < 5) { posts = posts.filter(p => p.team !== null || p.cop); partial = { pct: a, fresh: 0 }; }              // 아무도 앞지를 수 없다: 유력한 길목 쪽으로 미리 보내 둔다
      if (partial) { partial.need = need0; partial.R = R2; partial.sh = shares(posts.map(p => p.k), R2); posts.forEach((p, i) => { p.share = partial.sh[i]; }); }
    }
    // 완전히 둘러싸고 남은 팀은 기지에 두지 않고, 안쪽 유력 길목에 보내 포위망에 닿기 전에 잡는다
    if (!partial && posts.every(inTime)) { const used = new Set(posts.map(p => p.team)); for (const { k, a, x } of ahead(R, D, teams.map((x, i) => [i, run[x.unit].D]).filter(([i]) => !used.has(i)), [], { t: 0, few: 15, holds: posts.map(p => ({ k: p.k, x: -1, c: -1 })) })) posts.push(post(k, { share: through(k, R), due: D[from[k]], enemy: D[from[k]], team: x, arrive: a, depart: at + units[teams[x].unit].prep, est: guess(run[teams[x].unit].via, from[k]), extra: true })); }
    for (const p of posts) if (p.team !== null) { const r = run[teams[p.team].unit]; teams[p.team].legs.push(leg(r.via, r.D, from[p.k])); }
    S = { o, src, D, D0: D, seen0: -o.gap, R: partial ? partial.R : R, teams, small: [], cops: cops.filter(c => !hubs.some(h => h.team === c.id)).map(c => ({ id: c.id, st: c.st, node: police[c.st].node })), inside: cut.side, releaseAt: 0, pending: [], partial: !!partial }; S.posts = posts;
    for (const e of early) { const c = S.cops.find(c => c.id === e.team); if (c) { c.node = from[e.k]; c.ready = e.arrive; } }
    for (const p of posts) if (p.cop) { const c = S.cops.find(c => c.id === p.cop.id); if (c) { c.node = from[p.k]; c.ready = p.cop.arrive; } }
    return { kind: "start", t: 0, small: null, partial: partial && { pct: partial.pct, need: need0, fresh: partial.fresh }, likely: partial ? likely(posts.map(p => p.k), partial.sh, partial.R, true) : likely(cut.cut, sh, R), wait: [], releaseAt: 0, need: posts.filter(p => !p.extra).length, posts, teams, hubs, early, caught: (1 - left.size / Math.max(1, R.length)) * 100, modes: modes(src, D, T, o.gap, fug), grid: grid(D), area: area(cut.side), gridMeta: { GX, GY, X0, Y0, SX, SY },
      site: { lat: lat[src], lon: lon[src] }, units, police, done: Math.max(0, ...posts.filter(p => p.arrive !== null).map(p => p.arrive)) };
  }

  // 시각 t 에 팀이 있는(또는 다음에 지날) 교차로와 그 시각
  function where(t, team) {
    const l = team.legs[team.legs.length - 1]; if (!l) return [units[team.unit].node, Math.max(t, (S.o.issued || 0) + units[team.unit].prep)];
    for (const [v, a] of l.nodes) if (a >= t) return [v, a]; return [l.nodes[l.nodes.length - 1][0], t];
  }

  function settle(small, pool, teams, runOf) {         // 좁은 길로 간 경찰·군의 위치를 옮긴다
    for (const s of small.list || []) if (s.cop !== undefined && s.at >= 0) { pool[s.cop].node = s.at; pool[s.cop].ready = s.arrive; }
    for (const m of small.moved) { const r = runOf(m.team), l = leg(r.via, r.D, m.node), d = Math.max(0, m.arrive - l.at[l.at.length - 1]); l.nodes[l.nodes.length - 1][1] += d; teams[m.team].legs.push(l); }
  }

  // ───────── CCTV 포착: 새 위치 기준으로 즉시 줄이기 ─────────
  const NARROW_KM = 15;                               // 좁은 길은 위치가 이 반경 안으로 좁혀진 뒤에만 막는다. 넓을 때는 갈래가 너무 많아 팀만 흩어진다
  function reachKm(side, src) { const a = []; for (let i = 0; i < N; i++) if (side[i]) a.push(dist(lat[src], lon[src], lat[i], lon[i])); a.sort((x, y) => x - y); return a.length ? a[Math.floor(a.length * .95)] : 0; }
  const NONE = { list: null, moved: [] };

  // 포착 지점의 도로와 양쪽 진행 방향. k: 그 방향 구간, f: 구간에서 지난 비율, head: 방위(라디안)
  // 카메라 이름의 고속도로 노선과 도로 이름이 같은가. 분기점에서 엉뚱한 도로에 붙지 않게 한다. 알 수 없으면 null
  const ALIAS = { 천안논산: ["논산천안"], 통영대전: ["통영대전", "대전통영"], 중부: ["통영대전", "대전통영", "중부고속"], 새만금포항: ["새만금", "익산장수"], 익산포항: ["익산장수", "새만금포항"], 호남지: ["호남고속도로지"], 호남: ["호남고속도로"], 남해: ["남해고속도로"] };
  function onRoute(k, name) { const m = /^\s*\[([^\](]+)/.exec(name || ""); if (!m || name.slice(0, 8).includes("국도")) return null; const s = m[1].trim().replace(/선$/, ""), n = g.names[g.e[6 * k + 5]] || ""; if (s === "호남" && n.includes("지선")) return false; return (ALIAS[s] || [s]).some(x => n.includes(x)); }
  let leave = null;                                   // 교차점마다 나가는 구간
  function straight(k, far, each) {                   // 같은 길을 곧장 따라가며 구간마다 each를 부른다
    if (!leave) { leave = Array.from({ length: N }, () => []); for (let j = 0; j < M; j++) leave[from[j]].push(j); }
    const turn = j => { const p = shape(j), h = (a, b) => Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]); return [h(p[0], p[1]), h(p[p.length - 2], p[p.length - 1])]; };
    const seen = new Set([from[k]]); let km = 0, j = k;
    while (km < far && !seen.has(to[j])) { const v = to[j]; seen.add(v); km += dist(lat[from[j]], lon[from[j]], lat[v], lon[v]);
      each(j, km);
      const end = turn(j)[1], name = g.e[6 * j + 5]; let best = null, m = INF; for (const q of leave[v]) { if (seen.has(to[q])) continue; const s = (1 - Math.cos(turn(q)[0] - end)) + (g.e[6 * q + 5] === name ? 0 : .5) + (cls[q] === cls[j] ? 0 : .3); if (s < m) { m = s; best = q; } }
      if (best === null || m > 1.6) break; j = best; }
  }
  function follow(k, far = 45) {                      // 같은 길을 곧장 따라갈 때 7km 안으로 지나는 시·군, 만나는 차례로
    const got = new Map(), y = lat[from[k]], x = lon[from[k]];
    straight(k, far, (j, km) => { const v = to[j]; for (const p of places.police.slice(0, 48)) { const d = dist(lat[v], lon[v], p[1], p[2]); if (d < 7 && dist(y, x, p[1], p[2]) > 2 && !got.has(p[0])) got.set(p[0], km); } });
    return [...got.keys()];
  }
  // 국도 번호마다 그 번호 카메라들이 함께 가리키는 도로 이름을 센다. 교차로에서 위아래로 지나는 다른 길에 붙지 않게 한다
  const votes = new Map(), nameOf = k => g.names[g.e[6 * k + 5]] || "", routeNo = name => { const m = /국도\s*0*(\d+)/.exec((name || "").slice(0, 12)); return m ? m[1] : null; };
  function routeName(list, name) {                    // list: [[구간, 거리km]]. 그 국도로 보이는 도로 이름, 알 수 없으면 null
    const v = votes.get(routeNo(name)); if (!v) return null; let best = null, m = 2; for (const [k, d] of list) { const n = nameOf(k), c = n && d < .2 ? v.get(n) || 0 : 0; if (c > m) { m = c; best = n; } } return best;
  }
  let townAt = null; const townNodes = () => townAt || (townAt = places.police.slice(0, 48).map(p => [p[0], nearest(p[1], p[2])]));
  function ways(la, lo, name) {
    const nat = !!name && name.slice(0, 8).includes("국도"), fc = Math.cos(la * Math.PI / 180), near = [];
    for (let k = 0; k < M; k++) { if (dist(la, lo, lat[from[k]], lon[from[k]]) > 25 || (name && (nat ? cls[k] === 0 : cls[k] > 0))) continue; const p = shape(k); let L = 0, m = INF, at = 0, h = 0;
      for (let j = 0; j + 1 < p.length; j++) { const ax = (p[j][0] - lo) * fc, ay = p[j][1] - la, dx = (p[j + 1][0] - p[j][0]) * fc, dy = p[j + 1][1] - p[j][1], q = Math.hypot(dx, dy), u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (q * q || 1))), d = Math.hypot(ax + u * dx, ay + u * dy) * 111; if (d < m) { m = d; at = L + u * q; h = Math.atan2(dx, dy); } L += q; }
      if (m < .6) near.push({ k, d: m, f: at / (L || 1), head: h }); }
    if (near.some(x => onRoute(x.k, name))) near.splice(0, near.length, ...near.filter(x => onRoute(x.k, name)));
    const main = routeName(near.map(x => [x.k, x.d]), name); const all = near.slice(); if (main) near.splice(0, near.length, ...near.filter(x => nameOf(x.k) === main));
    if (!near.length) return [["북쪽", 0], ["동쪽", 90], ["남쪽", 180], ["서쪽", 270]].map(([text, a]) => ({ k: null, f: 0, head: a * Math.PI / 180, text }));   // 가까운 도로가 없으면 방위만 고른다
    near.sort((a, b) => a.d - b.d); const a = near[0], back = (L, m) => L.find(x => Math.cos(x.head - a.head) < -.5 && x.d < a.d + m), b = back(near, main ? .4 : .15) || (main && back(all.filter(x => cls[x.k] <= cls[a.k] + 1).sort((p, q) => p.d - q.d), .2)), out = b ? [a, b] : [a];
    // 방면 이름: 직선 방향이 아니라 도로를 따라갔을 때 그쪽으로 가야 더 빨리 닿는 시·군. 길이 굽으면 북쪽 도시로 가는 차도 카메라 앞에서는 남쪽을 향한다
    const rest = out.map(x => w[x.k] * (1 - x.f)), T = out.map((x, i) => dijkstra([[to[x.k], rest[i]]], 1).D), names = out.map(() => []);
    if (out.length === 2) for (const [n, v] of townNodes()) { const a = T[0][v], b = T[1][v], q = a < b ? 0 : 1, near = Math.min(a, b), gap = Math.abs(a - b); if (near < INF && dist(la, lo, lat[v], lon[v]) > 2 && (gap > near * .12 || Math.abs(gap - 2 * rest[1 - q]) < .05)) names[q].push([near, n]); }
    const other = i => new Set(out.length === 2 ? names[1 - i].map(p => p[1]) : []);
    const say = out.map((x, i) => { const bad = other(i), pass = follow(x.k).filter(n => !bad.has(n)), L = [...new Set([...pass.slice(0, 2), ...names[i].sort((p, q) => p[0] - q[0]).map(p => p[1])])].slice(0, 3); return L; });
    return out.map((x, i) => ({ k: x.k, f: x.f, head: x.head, text: DIR[Math.round((x.head * 180 / Math.PI + 360) / 45) % 8] + "쪽" + (say[i].length ? ` · ${say[i].join(", ")} 방면` : out.length === 2 && say[1 - i].length ? ` · ${say[1 - i][0]} 반대 방향` : "") }));
  }
  // 포착 시각 t0 부터의 이동 시각표. 되돌아갈 수도 있으므로 구간의 양 끝을 모두 넣는다
  function flee(la, lo, t0, way) {
    let src = nearest(la, lo), seeds = [[src, t0]];
    if (way && way.k !== null && way.k !== undefined) { const k = way.k, r = edgeMin.get(to[k] * N + from[k]); src = way.f < .5 ? from[k] : to[k]; seeds = [[to[k], t0 + w[k] / S.o.fug * (1 - way.f)]]; seeds.push([from[k], t0 + w[r === undefined ? k : r] / S.o.fug * way.f]); }
    return { src, seeds, D: withNarrow(dijkstra(seeds, S.o.fug).D, S.o.fug, t0) };
  }
  function reach(t, la, lo, lag, name) {              // 명령을 내리기 전에 먼저 보여줄 이동 가능 지역
    const W = ways(la, lo, name), { D } = flee(la, lo, t - lag, W[0]); let km = 0; for (let i = 0; i < N; i++) if (D[i] <= t) km = Math.max(km, dist(la, lo, lat[i], lon[i])); return { ways: W, km, grid: grid(D, t + 90) };
  }

  function sight(t, la, lo, lag = 0, way = null) {   // lag: 포착하고 몇 분 지나 명령하는가. way: 영상에서 확인한 도로와 진행 방향
    const { o, teams, cops } = S, back = S.src, { src, D } = flee(la, lo, t - lag, way), order = 5, site = { lat: lat[src], lon: lon[src] };
    const head = way && way.head != null ? way.head : dist(lat[back], lon[back], lat[src], lon[src]) > 2 ? bearing(back, src) : null;   // 확인한 진행 방향, 없으면 지난 확인 위치에서 온 방향
    const toward = v => head === null ? 0 : Math.cos(bearing(src, v) - head);                                                           // 1: 진행 방향, -1: 반대쪽
    // 앞길: 카메라가 비춘 길을 8분 따라간 곳의 방위. 목적지: 첫 위치에서 지금 위치를 거쳐 가면 크게 돌아가는 곳은 드물게 본다 (일부러 꺾는 경우를 위해 0은 아니다)
    const k1 = way && way.head != null && way.k != null ? way.k : null; let tip = -1, run8 = 0; if (k1 !== null) straight(k1, 25, j => { if (j !== k1 && run8 < 8) { tip = to[j]; run8 += w[j]; } });
    const front = k1 !== null && tip >= 0 && dist(lat[to[k1]], lon[to[k1]], lat[tip], lon[tip]) > 1 ? bearing(to[k1], tip) : head, D0 = S.D0, moved0 = D0[src] - D0[S.src0 ?? back] > 5;
    const aim = head === null ? null : { k: k1, head: front, to: i => { const turn = Math.exp(.8 * (Math.cos(bearing(src, i) - front) - 1)); return moved0 && D0[i] < INF ? turn * (.12 + .88 * Math.exp(-Math.max(0, D0[src] - D0[i] + D[i] - (t - lag) - 2) / 8)) : turn; } };
    const old = [...S.posts, ...(t < S.releaseAt ? S.pending : [])].filter(p => p.team !== null), escaped = !S.inside[src], postOf = new Map(old.map(p => [p.team, p]));
    const here = teams.map(x => where(t, x));
    const same = new Map(), go = (v, a) => { const q = v + "|" + a; if (!same.has(q)) same.set(q, dijkstra([[v, a]], o.arm, t + 90, wa)); return same.get(q); };   // 같은 곳에서 함께 떠나는 팀은 한 번만 계산한다
    const run = here.map(([v, a], i) => { let r = go(v, a + order); const p = postOf.get(i); if (p) { r = { ...r, D: r.D.slice() }; } if (p) r.D[from[p.k]] = Math.max(t, p.arrive); return r; });   // 지금 자리를 지키면 이동이 없다
    const leaves = (x, k) => Math.min(here[x][1] + order, run[x].D[from[k]]);   // 같은 교차로의 옆길로 옮길 때는 따로 출발하지 않는다
    const before = cops.map(c => [c.node, c.ready]);
    const spots = [...new Set(cops.filter(c => !(c.ready > t)).map(c => c.node))].filter(v => D[v] < t + 60), crun = new Map(spots.map(v => [v, dijkstra([[v, t + 2]], SIREN, t + 45, wa).D]));                  // 경찰은 2분 뒤 출발
    const bar = new Set(S.out); for (const s of S.small) if (s.team !== undefined && s.at >= 0 && D[s.at] < t + 25) bar.add(s.team);                             // 좁은 길을 막는 군 팀은 도주자가 곧 닿을 수 있으면 움직이지 않는다
    // 이미 자리 잡았거나 가고 있는 길목. 새 위치 기준으로도 도주자보다 먼저 막는 곳은 되도록 그대로 쓴다
    const ringPosts = [...S.posts, ...(t < S.releaseAt ? S.pending : [])], firstAt = p => Math.min(p.arrive ?? INF, p.cop ? p.cop.arrive : INF), heldT = new Map(), heldC = new Map(), held = new Set();
    for (const p of ringPosts) if (firstAt(p) <= D[from[p.k]] - 1) { held.add(p.k); if (p.team !== null && p.arrive <= D[from[p.k]] - 1 && !bar.has(p.team)) heldT.set(p.team, p.k); if (p.cop) { const i = cops.findIndex(c => c.id === p.cop.id); if (i >= 0) heldC.set(i, [p.k, Math.max(t, p.cop.arrive)]); } }
    const closed = !escaped && !S.partial && S.posts.length > 0 && S.posts.every(p => p.extra || firstAt(p) <= D[from[p.k]]);
    const af = new Float64Array(N), cf = new Float64Array(N).fill(INF), cs = new Int32Array(N).fill(-1); // 가장 빠른 군, 가장 빠른 경찰과 그 거점
    const fastest = () => { af.fill(INF); run.forEach((r, i) => { if (!bar.has(i)) for (let v = 0; v < N; v++) if (r.D[v] < af[v]) af[v] = r.D[v]; }); };
    spots.forEach((p, j) => { const X = crun.get(p); for (let v = 0; v < N; v++) if (X[v] < cf[v]) { cf[v] = X[v]; cs[v] = j; } });
    const fee = new Float64Array(spots.length), RINGS = [8, 12, 16, 20, 25, 30, 40, 50, 65, 80], bar0 = [...bar]; let best = null, delay, kept;
    const search = (lo, half) => { best = null; fee.fill(11); for (const H of RINGS) { if (H < lo) continue;         // 가장 좁은 원부터: 군이나 경찰이 도주자보다 먼저 닿는 길목만으로 막히는가
      const isT = outside(D, t + H); if (half) for (let i = 0; i < N; i++) if (isT[i] && S.inside[i] && toward(i) > .2) isT[i] = 0;   // half: 진행 방향 쪽은 기존 포위망을 그대로 두고 반대쪽만 좁힌다
      const isS = new Uint8Array(N); isS[src] = 1; if (isT[src]) continue;
      if (!escaped) for (let i = 0; i < N; i++) if (!S.inside[i] && D[i] > t + 5) isT[i] = 1;                                                // 기존 포위망보다 넓어지지 않게
      for (let turn = 0; turn < 5; turn++) {
        const c = minCut(isS, isT, k => { const v = from[k], d = D[v] - 1; const go = half && toward(v) > .2; return held.has(k) ? (go ? 1 : 3) : go && af[v] <= d ? 20 : af[v] <= d ? 10 : cf[v] <= d ? Math.round(fee[cs[v]]) : BIG; }, lo > 0); if (!c || !c.cut.length) break;
        const enemy = c.cut.map(k => D[from[k]]), wt = c.cut.map(k => 5 - cls[k]), inCut = new Set(c.cut), own = new Map([...heldT].filter(([i, k]) => inCut.has(k) && !bar.has(i)).map(([i, k]) => [k, i])), stayT = new Set(own.values()), cost = run.map((r, i) => c.cut.map(k => bar.has(i) || (stayT.has(i) ? own.get(k) !== i : own.has(k)) ? INF : r.D[from[k]])); let last = [];
        // 쉬는 팀이 제시간에 닿는 길목에는 이미 자리 잡은 팀을 부르지 않는다. 그래서 못 막는 곳이 생기면 모두 쓴다
        const rest = c.cut.map((_, i) => run.some((r, x) => !heldT.has(x) && cost[x][i] <= enemy[i])), calm = cost.map((row, x) => heldT.has(x) && !stayT.has(x) ? row.map((v, i) => rest[i] || toward(from[heldT.get(x)]) > .2 ? INF : v) : row);   // 진행 방향 앞쪽 팀은 부르지 않는다
        for (const ofP of [assign(calm, enemy, wt), assign(cost, enemy, wt)]) {                        // 쉬는 팀과 경찰로 모자랄 때만 모두 쓴다
        // 군이 도주자보다 늦는 길목은 경찰이 먼저 막는다
        const need = c.cut.map((_, i) => i).filter(i => ofP[i] < 0 || cost[ofP[i]][i] > enemy[i]), cop = new Map();
        const ownC = new Map([...heldC].filter(([, [k]]) => need.some(i => c.cut[i] === k)).map(([x, [k, a]]) => [x, [k, a]])), takenC = new Set([...ownC.values()].map(v => v[0])), copAt = (x, i) => { const h = ownC.get(x), k = c.cut[i]; if (h) return h[0] === k ? h[1] : INF; if (takenC.has(k)) return INF; const q = cops[x]; return !(q.ready > t) && crun.has(q.node) ? crun.get(q.node)[from[k]] : INF; };
        const cp = assign(cops.map((_, x) => need.map(i => copAt(x, i))), need.map(i => enemy[i]), need.map(i => wt[i]));
        need.forEach((i, j) => { if (cp[j] >= 0) { const a = copAt(cp[j], i); if (a <= enemy[i]) cop.set(i, { id: cops[cp[j]].id, arrive: a, x: cp[j], stay: ownC.has(cp[j]) }); } });
        const miss = need.filter(i => !cop.has(i)), bad = miss.length; if (!best || bad < best.bad) best = { c, enemy, cost, ofP, cop, bad, H, isT };
        if (!bad) return; last = miss; }
        for (const j of new Set(last.map(i => cs[from[c.cut[i]]]))) if (j >= 0) fee[j] = Math.min(400, fee[j] * 1.7);                        // 경찰차가 모자란 거점의 길목은 비싸게 매겨 다시 자른다
      }
    } };
    // 새 포위망이 닫히기 전에 도주자가 닿을 수 있는 기존 길목의 팀은, 닫힌 뒤에 출발한다. 그래서 새 길목에 늦어지면 그 팀을 빼고 다시 찾는다
    const plan = (lo, half) => { let keep = null; bar.clear(); bar0.forEach(x => bar.add(x));
    for (let turn = 0; turn < 4; turn++) {
      fastest(); search(lo, half); if (!best) break;
      const first = i => Math.min(best.ofP[i] >= 0 ? best.cost[best.ofP[i]][i] : INF, best.cop.has(i) ? best.cop.get(i).arrive : INF);
      best.done = Math.max(t, ...best.c.cut.map((_, i) => first(i)).filter(x => isFinite(x) && x < t + 90)); delay = new Map(); kept = 0; const broke = [];
      best.ofP.forEach((x, i) => { const p = x >= 0 && postOf.get(x); if (p && p.k !== best.c.cut[i] && D[from[p.k]] < best.done) { delay.set(x, best.done - t); best.cost[x][i] += best.done - t; kept++; if (first(i) > best.enemy[i]) { broke.push(x); best.bad++; } } });
      Object.assign(best, { delay, kept }); if (!keep || best.bad < keep.bad) keep = best; if (!broke.length) break; broke.forEach(x => bar.add(x));
    }
    best = keep; if (!best) return null;
      // 이 원을 비켜 가는 좁은 길까지 막을 수 있는지 본다
      const mains = best.c.cut.map((k, i) => ({ k, lat: lat[from[k]], lon: lon[from[k]] })), used = new Set(best.ofP.filter(x => x >= 0)), busyCop = new Set([...best.cop.values()].map(c => c.id));
      best.pool = cops.filter(c => !busyCop.has(c.id) && !(c.ready > t)); const idle = teams.map((_, i) => i).filter(i => !used.has(i) && !bar.has(i) && !(postOf.has(i) && D[from[postOf.get(i).k]] < best.done));
      best.km = reachKm(best.c.side, src); best.small = best.km > NARROW_KM ? NONE : blockNarrow(best.c.side, mains, D, t, best.pool, i => crun.get(best.pool[i].node), idle, i => run[i].D, src); best.miss = (best.small.list || []).filter(x => !x.ok).length;
      best.moves = best.c.cut.reduce((n, k, i) => { const x = best.ofP[i]; return n + (x < 0 || heldT.get(x) === k ? 0 : heldT.has(x) ? (toward(from[heldT.get(x)]) > .2 ? 1.5 : toward(from[heldT.get(x)]) < -.2 ? .3 : .8) : .4); }, 0) + [...best.cop.values()].filter(c => !c.stay).length * .4;   // 쉬던 팀의 이동은 가볍게 본다
      best.score = best.bad * 300 + best.miss * .1 + best.moves + MOVE * (sure ? 2 : 1) * (best.ratio = Math.sqrt(size(best.c.side) / sizeOld)) * ringPosts.length - (sure && half ? ringPosts.length * .15 : 0); best.half = !!half;
      if (sure && best.ratio > .85) best.score += 1e5; return best; };   // 방향을 확인했으면 확실히 좁아지는 안을 먼저 고른다
    // 옮기는 비용: 사람이 움직이는 동안 틈이 생기므로, 범위가 확실히 줄 때만 옮긴다. MOVE 가 작을수록 덜 움직인다
    const MOVE = o.move || 2, sure = closed && !!way && way.head != null && MOVE >= 2, size = a => { let n = 0; for (let i = 0; i < N; i++) n += a[i]; return n; }, sizeOld = Math.max(1, size(S.inside));
    // 큰길만 보면 가장 좁은 원이 낫지만, 좁은 길이 뚫리면 더 넓은 원과 비교해 못 막는 곳이 가장 적은 원을 쓴다
    let win = null;
    for (const half of head !== null && closed ? [false, true] : [false]) { let from0 = 0; const seen = new Set();
    for (let n = 0; n < 6; n++) { const p = plan(from0, half); if (!p) break; const id = p.c.cut.join(); if (!win || p.score < win.score) win = p; const i = RINGS.indexOf(p.H); if (i < 0 || i === RINGS.length - 1 || seen.has(id) || n > 3) break; seen.add(id); from0 = RINGS[i + 1]; } }
    best = win; if (best) ({ delay, kept } = best);
    const heading = head === null ? null : DIR[Math.round((head * 180 / Math.PI + 360) / 45) % 8];
    if (!best || best.bad || (closed && (sure ? best.ratio > .85 : best.score >= MOVE * ringPosts.length))) { const p = intercept(); if (p) return p; }

    // 완전히 둘러쌀 수 없을 때: 도주자보다 먼저 닿는 길목 가운데 유력 경로를 가장 많이 끊는 곳부터 막는다
    function intercept() {
      bar.clear(); bar0.forEach(i => bar.add(i));          // 앞 계산에서 잠시 뺀 팀을 되돌린다
      const T = outside(D, t + 60), R = sampleRoutes(src, T, D, t + 85, 10, 60, 7, aim); if (!R.length) return null;
      const holdAll = closed ? S.posts : ringPosts, shut = closed;                   // 기존 포위망이 아직 닫혀 있으면 그 팀은 빼지 않는다
      const fixed = new Set(shut ? S.posts.filter(p => !p.extra).map(p => p.team) : []), fixedCop = new Set(shut ? S.posts.filter(p => p.cop).map(p => p.cop.id) : []);
      const army = run.map((x, i) => [i, x.D]).filter(([i]) => !bar.has(i) && !fixed.has(i)), car = cops.map((c, i) => [i, crun.get(c.node)]).filter(([i, X]) => X && !(cops[i].ready > t) && !fixedCop.has(cops[i].id));
      const pick = ahead(R, D, army, car, shut ? { t, few: 8, holds: S.posts.filter(p => !p.extra || held.has(p.k)).map(p => ({ k: p.k, x: p.extra && heldT.has(p.team) ? p.team : -1, c: -1 })) } : { t, holds: ringPosts.filter(p => held.has(p.k)).map(p => ({ k: p.k, x: heldT.has(p.team) ? p.team : -1, c: p.cop ? cops.findIndex(c => c.id === p.cop.id) : -1 })) }), usedT = new Set(pick.filter(p => p.x >= 0).map(p => p.x)), usedC = new Set(pick.filter(p => p.c >= 0).map(p => p.c));
      const usedId = new Set([...usedC].map(i => cops[i].id)), have = new Set(pick.map(p => p.k)), keep = holdAll.map(p => ({ ...p, team: p.team !== null && (usedT.has(p.team) || bar.has(p.team)) ? null : p.team, cop: p.cop && usedId.has(p.cop.id) ? null : p.cop })).filter(p => (p.team !== null || p.cop) && !have.has(p.k)).map(p => ({ ...p, arrive: p.team === null ? null : p.arrive, stay: true, extra: shut && !!p.extra, hold: false, depart: null, due: firstAt(p) > D[from[p.k]] ? D[from[p.k]] : null, enemy: D[from[p.k]] < INF ? D[from[p.k]] : null }));
      const fresh = pick.map(({ k, a, x, c }) => { const cop = c >= 0 ? { id: cops[c].id, arrive: a, x: c } : null, stay = x >= 0 && postOf.has(x) && postOf.get(x).k === k; if (cop) { cops[c].node = from[k]; cops[c].ready = a; }
        return post(k, { due: D[from[k]], enemy: D[from[k]], team: x >= 0 ? x : null, arrive: x >= 0 ? a : null, depart: x < 0 || stay ? null : leaves(x, k), stay, cop, hold: false, extra: shut, est: x >= 0 && !stay && guess(run[x].via, from[k]) }); });
      for (const p of fresh) if (p.team !== null && !p.stay) teams[p.team].legs.push(leg(run[p.team].via, run[p.team].D, from[p.k]));
      const posts = [...fresh, ...keep], ok = new Set(posts.filter(p => firstAt(p) <= (p.enemy ?? INF)).map(p => p.k)), hit = R.filter(path => path.some(k => ok.has(k))).length / R.length * 100;
      if (best) { const f = i => Math.min(best.ofP[i] >= 0 ? best.cost[best.ofP[i]][i] : INF, best.cop.has(i) ? best.cop.get(i).arrive : INF), sh = shares(best.c.cut, sampleRoutes(src, best.isT, D, t + best.H + 25, 10, 60, 7, aim)), all = sh.reduce((a, b) => a + b, 0) || 1; if (!shut && sh.reduce((a, b, i) => a + (f(i) <= best.enemy[i] ? b : 0), 0) / all * 100 >= hit) { undo(); return null; } }
      function undo() { for (const p of fresh) { if (p.team !== null && !p.stay) teams[p.team].legs.pop(); if (p.cop) { cops[p.cop.x].node = before[p.cop.x][0]; cops[p.cop.x].ready = before[p.cop.x][1]; } } }
      const sh = shares(posts.map(p => p.k), R); posts.forEach((p, i) => { p.share = sh[i]; }); const isS = new Uint8Array(N); for (let i = 0; i < N; i++) if (D[i] < t + 30) isS[i] = 1; const full = minCut(isS, T, () => 10), side = shut ? S.inside : Uint8Array.from(D, d => d < t + 60 ? 1 : 0), done = Math.max(t, ...posts.map(firstAt).filter(isFinite));
      Object.assign(S, { posts, src, D, R, seen0: t - lag, ahead: way && way.head != null && way.k != null ? way.k : null, inside: side, releaseAt: shut ? S.releaseAt : t, pending: shut ? S.pending : [], small: [], partial: !shut });
      return { kind: "sight", t, seen: t - lag, need: posts.filter(p => !p.extra).length, small: null, likely: likely(posts.map(p => p.k), sh, R, true), meet: meet(posts, R, D), heading, posts, teams, escaped, wait: shut && t < S.releaseAt ? S.pending : [], releaseAt: shut ? Math.max(t, S.releaseAt) : t, done, site, grid: grid(D, t + 90), area: area(side), radius: 60, kept: 0, holes: shut ? 0 : 1, partial: shut ? null : { pct: hit, need: full ? full.cut.length : null, fresh: fresh.length }, same: shut, fresh: fresh.length, moved: fresh.filter(p => p.team !== null && !p.stay).length, copMoved: fresh.filter(p => p.cop).length };
    }
    const R = sampleRoutes(src, best.isT, D, t + best.H + 25, 10, 60, 7, aim); best.sh = shares(best.c.cut, R);
    const posts = best.c.cut.map((k, i) => { const x = best.ofP[i], a = x >= 0 ? best.cost[x][i] : null, stay = x >= 0 && postOf.has(x) && postOf.get(x).k === k, cop = best.cop.get(i) || null;
      if (cop) { cops[cop.x].node = from[k]; cops[cop.x].ready = cop.arrive; }
      return post(k, { share: best.sh[i], due: stay && a <= t ? null : cop ? t + 60 : best.enemy[i], enemy: best.enemy[i], team: x >= 0 ? x : null, arrive: a, depart: x < 0 || stay ? null : leaves(x, k) + (delay.get(x) || 0), stay, cop, hold: x >= 0 && !!delay.get(x), est: x >= 0 && !stay && guess(run[x].via, from[k]) }); });
    const used = new Set(posts.filter(p => p.team !== null).map(p => p.team)), moving = new Set(posts.filter(p => p.team !== null && !p.stay).map(p => p.team)), wait = old.filter(p => !used.has(p.team) && !p.extra);
    for (const p of posts) if (moving.has(p.team)) { const l = leg(run[p.team].via, run[p.team].D, from[p.k]), z = delay.get(p.team) || 0; if (z) { l.at = l.at.map(a => a + z); l.nodes = l.nodes.map(([v, a]) => [v, a + z]); } teams[p.team].legs.push(l); }
    const { small, pool } = best;
    settle(small, pool, teams, i => run[i]);
    const gone = new Set(small.moved.map(m => m.team)), stayOld = wait.filter(p => !gone.has(p.team));
    // 새 포위망을 짜고 남은 팀은 앞길 안쪽 길목으로 보낸다. 이미 안쪽에서 앞길을 막고 있는 팀은 되도록 그대로 둔다
    const ring = posts.length, busy = new Set([...used, ...gone, ...bar0, ...wait.map(p => p.team)]), inner = S.posts.filter(p => p.extra && p.team !== null && !busy.has(p.team) && held.has(p.k) && D[from[p.k]] > t && best.c.side[from[p.k]]), have = new Set(posts.map(p => p.k));
    const more = ahead(R, D, run.map((x, i) => [i, x.D]).filter(([i]) => !busy.has(i)), [], { t, few: 8, holds: [...posts.map(p => ({ k: p.k, x: -1, c: -1 })), ...inner.map(p => ({ k: p.k, x: p.team, c: -1 }))] }).filter(p => !have.has(p.k)), sent = new Set(more.map(p => p.x)), at0 = (x, k) => postOf.has(x) && postOf.get(x).k === k;
    for (const p of inner) if (!sent.has(p.team) && !have.has(p.k)) posts.push({ ...p, share: through(p.k, R), stay: true, depart: null, due: D[from[p.k]], enemy: D[from[p.k]] });
    for (const { k, a, x } of more) { posts.push(post(k, { share: through(k, R), due: D[from[k]], enemy: D[from[k]], team: x, arrive: a, depart: at0(x, k) ? null : leaves(x, k), stay: at0(x, k), cop: null, hold: false, extra: true, est: !at0(x, k) && guess(run[x].via, from[k]) })); if (!at0(x, k)) teams[x].legs.push(leg(run[x].via, run[x].D, from[k])); }
    Object.assign(S, { posts, src, D, R, seen0: t - lag, ahead: way && way.head != null && way.k != null ? way.k : null, inside: best.c.side, releaseAt: best.done, pending: stayOld, small: small.list || [], partial: false });
    return { kind: "sight", t, seen: t - lag, need: ring, small: small.list, likely: likely(best.c.cut, best.sh, R), meet: meet(posts, R, D), heading, half: best.half, km: best.km, moved: posts.filter(p => p.team !== null && !p.stay).length, copMoved: [...best.cop.values()].filter(c => !c.stay).length, posts, teams, escaped, wait: stayOld, releaseAt: best.done, done: best.done, site, grid: grid(D, t + 90), area: area(best.c.side), radius: best.H, kept, holes: best.bad };
  }

  // ───────── 포착 없이 전진: 예비 팀이 안쪽을 먼저 막고, 사이를 수색한 뒤 기존 길목을 푼다 ─────────
  function advance(t) {
    const { o, teams, src } = S; if (S.partial) return { fail: true, t, why: "아직 완전히 둘러싸지 못해 좁혀 들어갈 수 없습니다. CCTV로 새 위치를 찍으면 유력 경로를 다시 막습니다." }; if (t < S.releaseAt) return { fail: true, t, why: "앞 단계가 아직 끝나지 않았습니다. 새 길목 차단과 수색이 끝난 뒤 다시 전진할 수 있습니다." };
    const main = S.posts.filter(p => !p.extra), extras = S.posts.filter(p => p.extra && p.team !== null), held = main.filter(p => p.team !== null || p.cop), gaps = main.length - held.length, order = 5;
    const late = held.filter(p => !(p.arrive !== null && p.arrive <= t) && !(p.cop && p.cop.arrive <= t)).length, busy = new Set([...held.map(p => p.team), ...S.small.map(s => s.team)]), spare = teams.map((_, i) => i).filter(i => !busy.has(i) && !(S.out && S.out.has(i)));
    if (gaps || late) return { fail: true, t, why: gaps ? `빈 길목 ${gaps}곳이 있어 전진할 수 없습니다. ${gaps}팀을 더 투입하거나 CCTV 포착이 필요합니다.` : `아직 도착하지 않은 팀 ${late}개가 있습니다.` };
    if (!spare.length) return { fail: true, t, why: "예비 팀이 없어 전진할 수 없습니다. 예비 1팀 이상 또는 CCTV 포착이 필요합니다." };
    const D = dijkstra([[src, 0]], 1).D, wall = new Uint8Array(M); for (const p of held) wall[p.k] = 1;
    const c = [lat[src], lon[src]], ang = p => Math.atan2(p.lat - c[0], p.lon - c[1]), ring = [...held].sort((a, b) => ang(a) - ang(b)), n = ring.length, cand = [];
    const seen = dijkstra([[src, 0]], 1, INF, w, wall).D, here = spare.map(i => where(t, teams[i])), run = here.map(([v, a]) => dijkstra([[v, a + order]], o.arm, t + 65, wa));
    const rf = new Float64Array(N).fill(INF); for (const r of run) for (let v = 0; v < N; v++) if (r.D[v] < rf[v]) rf[v] = r.D[v];
    for (const z of [3, 5, 8, 12, 18].filter(z => z < n)) for (let i = 0; i < n; i += Math.max(1, z >> 1)) {
      const grp = Array.from({ length: z }, (_, j) => ring[(i + j) % n]), lim = Math.min(...grp.map(p => D[from[p.k]])) * .72, isT = new Uint8Array(N), isS = Uint8Array.from(D, (d, v) => d < lim && seen[v] < INF ? 1 : 0), open = new Set(grp.map(p => p.k));
      for (const p of grp) isT[to[p.k]] = 1; for (const p of grp) if (isS[to[p.k]]) isT[to[p.k]] = 0;
      const r = minCut(isS, isT, k => open.has(k) ? 1 : wall[k] ? 0 : rf[from[k]] <= t + 60 ? 1 : BIG); if (!r) continue;
      const fresh = r.cut.filter(k => !open.has(k)), gone = grp.filter(p => !r.cut.includes(p.k)); if (gone.length > fresh.length - (fresh.length ? 1 : 0) && fresh.length && gone.length) cand.push({ fresh, gone, gain: gone.length - fresh.length });
    }
    cand.sort((a, b) => b.gain - a.gain || a.fresh.length - b.fresh.length); const pick = [], used = new Set(); let left = spare.length;
    for (const x of cand) if (x.fresh.length <= left && !x.gone.some(p => used.has(p.k)) && !x.fresh.some(k => used.has(k))) { pick.push(x); left -= x.fresh.length; x.gone.forEach(p => used.add(p.k)); x.fresh.forEach(k => used.add(k)); }
    if (!pick.length) return { fail: true, t, why: `예비 ${spare.length}팀으로 줄일 수 있는 구간이 없습니다. 예비 팀을 늘리거나 CCTV 포착이 필요합니다.` };
    let cut = pick.flatMap(x => x.fresh);
    const cost = run.map(r => cut.map(k => r.D[from[k]])), ofP = assign(cost, cut.map(() => t + 60), cut.map(() => 1)), fresh = [];
    // 제시간에 갈 예비 팀이 없는 구간은 이번 단계에서 뺀다
    const okK = new Set(cut.filter((_, i) => ofP[i] >= 0 && cost[ofP[i]][i] <= t + 60)), go = pick.filter(x => x.fresh.every(k => okK.has(k)));
    if (!go.length) return { fail: true, t, why: "예비 팀이 60분 안에 닿는 안쪽 길목이 없습니다. CCTV 포착이 필요합니다." };
    const goK = new Set(go.flatMap(x => x.fresh));
    cut.forEach((k, i) => { if (!goK.has(k)) return; const r = run[ofP[i]], x = spare[ofP[i]]; teams[x].legs.push(leg(r.via, r.D, from[k])); fresh.push(post(k, { share: 0, due: t + 60, enemy: null, team: x, arrive: r.D[from[k]], depart: here[ofP[i]][1] + order, stay: false, est: guess(r.via, from[k]) })); });
    const gone = new Set(go.flatMap(x => x.gone.map(p => p.k))), keep = held.filter(p => !gone.has(p.k)).map(p => ({ ...p, stay: true, due: p.arrive > t || p.arrive === null ? p.due : null })), sentX = new Set(fresh.map(p => p.team)), posts = [...fresh, ...keep], inner = extras.filter(p => !sentX.has(p.team) && !posts.some(q => q.k === p.k)).map(p => ({ ...p, stay: true, due: null }));
    const wall2 = new Uint8Array(M); for (const p of posts) wall2[p.k] = 1; const now = dijkstra([[src, 0]], 1, INF, w, wall2).D; let strip = 0;
    for (let k = 0; k < M; k++) if (seen[from[k]] < INF && now[from[k]] === INF) strip += km[k] / 2;
    const closed = Math.max(...fresh.map(p => p.arrive)), sweep = Math.max(10, strip / (Math.max(1, S.cops.length) * 25) * 60), releaseAt = closed + sweep, smallOld = S.small;
    const R = sampleRoutes(src, Uint8Array.from(now, d => d === INF ? 1 : 0), D, INF, 6, 60), sh = shares(posts.map(p => p.k), R); posts.forEach((p, i) => { p.share = sh[i]; });
    const side = Uint8Array.from(now, d => d < INF ? 1 : 0), taken = new Set([...held.filter(p => p.cop).map(p => p.cop.id), ...S.small.filter(s => s.who).map(s => s.who.slice(3))]);
    const pool = S.cops.filter(c => !taken.has(c.id) && !(c.ready > t)), spotD = new Map(); for (const c of pool) if (!spotD.has(c.node) && dist(lat[c.node], lon[c.node], lat[src], lon[src]) < 45) spotD.set(c.node, dijkstra([[c.node, t + 2]], SIREN, t + 45, wa).D);
    const usedNow = new Set(fresh.map(p => p.team)), idle = spare.map((x, i) => [x, i]).filter(([x]) => !usedNow.has(x));
    const small = reachKm(side, src) > NARROW_KM ? NONE : blockNarrow(side, posts, null, t, pool, i => spotD.get(pool[i].node), idle.map(x => x[0]), x => run[spare.indexOf(x)].D, src); settle(small, pool, teams, x => run[spare.indexOf(x)]);
    const need = posts.length; posts.push(...inner);
    Object.assign(S, { posts, inside: Uint8Array.from(now, d => d < INF ? 1 : 0), releaseAt, pending: held.filter(p => gone.has(p.k)), small: small.list || [] });
    return { kind: "advance", t, need, small: small.list, smallOld, likely: likely(posts.map(p => p.k), sh, R), heading: null, posts, teams, wait: S.pending, releaseAt, done: closed, sweep, strip, site: null, area: area(S.inside), grid: grid(Float64Array.from(now, d => d < INF ? 0 : INF)) };
  }
  // ───────── 어느 CCTV의 몇 시 영상을 볼지 ─────────
  // cams: [이름, 위도, 경도]. 카메라마다 비추는 도로 구간을 미리 찾아 둔다 (고속도로 카메라는 고속도로에만 붙인다)
  let camOn = null, camN = 0, camAt = [];
  function setCams(cams) {
    camOn = new Map(); camN = cams.length; camAt = cams; const cell = new Map(), key = (la, lo) => Math.floor(la * 50) * 100000 + Math.floor(lo * 50), hit = cams.map(() => []);
    cams.forEach((c, i) => { const q = key(c[1], c[2]); if (!cell.has(q)) cell.set(q, []); cell.get(q).push(i); });
    for (let k = 0; k < M; k++) { const p = shape(k); for (let j = 0; j + 1 < p.length; j++) { const [x1, y1] = p[j], [x2, y2] = p[j + 1], n = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / .015)), near = new Set();
      for (let s = 0; s <= n; s++) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of cell.get(key(y1 + (y2 - y1) * s / n + a * .02, x1 + (x2 - x1) * s / n + b * .02)) || []) near.add(i);
      for (const i of near) { const nat = cams[i][0].slice(0, 8).includes("국도"); if (nat ? cls[k] === 0 : cls[k] > 0) continue; const f = Math.cos(cams[i][1] * Math.PI / 180), ax = (x1 - cams[i][2]) * f, ay = y1 - cams[i][1], dx = (x2 - x1) * f, dy = y2 - y1, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + u * dx, ay + u * dy) * 111; if (d < .5) hit[i].push([k, d]); } } }
    votes.clear(); hit.forEach((h, i) => { const no = routeNo(cams[i][0]); if (!no) return; if (!votes.has(no)) votes.set(no, new Map()); const v = votes.get(no); for (const n of new Set(h.filter(x => x[1] < .15).map(x => nameOf(x[0])))) if (n) v.set(n, (v.get(n) || 0) + 1); });
    hit.forEach((h, i) => { const main = routeName(h, cams[i][0]); if (main) h = h.filter(x => nameOf(x[0]) === main); if (h.some(x => onRoute(x[0], cams[i][0]))) h = h.filter(x => onRoute(x[0], cams[i][0])); const m = Math.min(...h.map(x => x[1])); for (const [k, d] of h) if (d <= m + .08) { if (!camOn.has(k)) camOn.set(k, new Set()); camOn.get(k).add(i); } });
  }
  // 확인할 시간대는 계산보다 40% 일찍 지나는 경우부터 잡는다 (교통 자료가 실제보다 느릴 때 놓치지 않게)
  // 마지막 확인 위치에서 지날 법한 순서대로, 시간대마다 아직 안 본 경로를 가장 많이 비추는 카메라를 고른다
  function look(t) {
    if (!camOn || !S.R || !S.R.length) return []; const on = Array.from({ length: camN }, () => null), t0 = S.seen0;
    S.R.forEach((path, r) => { for (const k of path) for (const i of camOn.get(k) || []) { const x = on[i] || (on[i] = { r: new Set(), at: INF }); x.r.add(r); x.at = Math.min(x.at, D0(k)); } });
    function D0(k) { return S.D[from[k]]; }
    const out = [], edge = [0, .7, 3, 6, 10, 15, 20, 30, 45, 60, 90, 120];   // 첫 칸은 방금 확인한 카메라 자신이라, 바로 다음 카메라가 밀리지 않게 앞쪽을 잘게 나눈다
    for (let b = 0; b + 1 < edge.length; b++) { const list = []; on.forEach((x, i) => { if (x && x.at - t0 >= edge[b] && x.at - t0 < edge[b + 1] && x.at < t + 30) list.push([i, x]); }); const seen = new Map(), twice = edge[b] >= .7 && edge[b] < 15 ? 2 : 1;   // 가까운 곳은 한 대가 놓쳐도 되게 두 대가 겹쳐 본다
      for (let n = 0; n < 4 * twice; n++) { let best = null, m = Math.max(2, S.R.length * .04); for (const e of list) { let c = 0; for (const r of e[1].r) if ((seen.get(r) || 0) < twice) c++; if (c > m) { m = c; best = e; } } if (!best) break; list.splice(list.indexOf(best), 1); for (const r of best[1].r) seen.set(r, (seen.get(r) || 0) + 1);
        const go = best[1].at - t0; out.push({ i: best[0], from: t0 + go * .6 - .5, to: best[1].at + go * .6 + 3, p: best[1].r.size / S.R.length * 100 }); } }
    // 방향을 확인했으면, 그 길을 그대로 달릴 때 15분 안에 만나는 카메라는 확률과 상관없이 모두 본다
    if (S.ahead != null) { const has = new Map(out.map(x => [x.i, x])); let go = 0; straight(S.ahead, 40, j => { if (go > 15) return; for (const i of camOn.get(j) || []) { const x = has.get(i); if (x) { x.ahead = true; continue; } const y = { i, from: t0 + go * .6 - .5, to: t0 + go * 1.6 + 3, p: on[i] ? on[i].r.size / S.R.length * 100 : 0, ahead: true }; has.set(i, y); out.push(y); } go += w[j] / S.o.fug; }); }
    return out.sort((a, b) => a.from - b.from);
  }

  // ───────── 예상 위치: 표본 경로마다 t 시각에 와 있을 지점을 구해, 5km 안에 가장 많이 모인 곳부터 센다 ─────────
  // wall: [[길목, 차단 시각]]. 이미 막힌 길목을 지났어야 하는 경로는 뺀다(잡히지 않았으므로). 속도는 가정의 70~100%로 나눠 본다
  function predict(t, wall = []) {
    const shut = new Map(wall), at = [], R = S.R || [];
    R.forEach((path, r) => { let x = S.seen0; const v = S.o.fug * (.7 + .1 * (r % 4)); for (const k of path) { if (shut.has(k) && shut.get(k) <= x) return; const d = w[k] / v; if (x + d > t) { const f = Math.max(0, (t - x) / d); at.push([k, lat[from[k]] + (lat[to[k]] - lat[from[k]]) * f, lon[from[k]] + (lon[to[k]] - lon[from[k]]) * f]); return; } x += d; } });
    const cell = new Map(); for (const [, a, b] of at) { const q = `${Math.round(a * 60)},${Math.round(b * 50)}`, c = cell.get(q) || cell.set(q, [0, 0, 0]).get(q); c[0]++; c[1] += a; c[2] += b; }
    const top = []; let rest = at; for (let n = 0; n < 3 && rest.length; n++) { let best = null, m = 0; for (const p of rest) { let c = 0; for (const q of rest) if (dist(p[1], p[2], q[1], q[2]) < 5) c++; if (c > m) { m = c; best = p; } }
      const p = m / at.length * 100; if (n && p < 4) break; const d = describe(best[0]); top.push({ lat: best[1], lon: best[2], p, town: d.town, road: d.road, dir: DIR[Math.round((bearing(from[best[0]], to[best[0]]) * 180 / Math.PI + 360) / 45) % 8], km: dist(best[1], best[2], lat[S.src], lon[S.src]) }); rest = rest.filter(q => dist(best[1], best[2], q[1], q[2]) >= 5); }
    return { t, top, left: at.length / Math.max(1, R.length), dots: [...cell.values()].map(([c, a, b]) => [b / c, a / c, c / at.length * 100]) };
  }
  // ───────── 시뮬레이션의 가상 도주 차량: 유력 경로와 같은 방식으로 뽑되 씨앗이 달라 어느 길인지 미리 알 수 없다 ─────────
  // bend: 도중에 방향을 꺾는 도주자. 25~45분 거리의 아무 곳에 들렀다가 다른 쪽으로 빠져나간다
  // 논문의 두 성향으로 달리는 도주자. 정해 둔 비율로 길을 잘못 들고, 그때마다 거기서 다시 길을 찾는다
  function flight(r, mode) {
    const T = outside(S.D, 85), dst = [], W = new Float64Array(M), nm = Float64Array.from(g.names, () => .9 + .2 * r()), wrong = mode === "hot" ? .05 + .05 * r() : .02 + .03 * r(); for (let i = 0; i < N; i++) if (T[i] && S.D[i] < 125) dst.push(i); const goal = dst[Math.floor(r() * dst.length)];
    for (let k = 0; k < M; k++) W[k] = w[k] * nm[g.e[6 * k + 5]] * (mode === "hot" ? HOT[cls[k]] : 1) + (mode === "cool" ? shy(k) : 0);
    const out = Array.from({ length: N }, () => []); for (let k = 0; k < M; k++) out[from[k]].push(k);
    const path = []; let at = S.src, prev = -1, plan = pathTo(dijkstra([[at, 0]], 1, INF, W).via, goal);
    while (at !== goal && path.length < 900) { let k = plan.shift(); if (k === undefined) break; if (prev >= 0 && r() < wrong) { const o = out[at].filter(j => j !== k && to[j] !== from[prev]); if (o.length) { k = o[Math.floor(r() * o.length)]; plan = pathTo(dijkstra([[to[k], 0]], 1, INF, W).via, goal); } } path.push(k); prev = k; at = to[k]; }
    return path;
  }
  function facing(c) { const [name, la, lo] = camAt[c.i], W = ways(la, lo, name); c.name = name; c.lat = la; c.lon = lo; c.way = W.reduce((a, b) => Math.cos(b.head - c.head) > Math.cos(a.head - c.head) ? b : a); if (Math.cos(c.way.head - c.head) < .3) c.way = null; return c; }   // 지나간 카메라에서 본 진행 방향
  function runaway(seed, bend = false, bare = false) {   // bare: 카메라 방향은 나중에 facing 으로 구한다
    const r = rng(seed + 1000), R = sampleRoutes(S.src, outside(S.D, 85), S.D, 125, 3, 12, seed + 1000); if (!R.length) return { fail: true, why: "이 위치에서는 가상 도주 경로를 만들 수 없습니다." };
    let path = R[Math.floor(r() * R.length)]; if (bend === "cool" || bend === "hot") path = flight(r, bend); else if (bend) { const mid = []; for (let i = 0; i < N; i++) if (S.D[i] > 25 && S.D[i] < 45) mid.push(i); const m = mid[Math.floor(r() * mid.length)], A = dijkstra([[S.src, 0]]), B = dijkstra([[m, 0]]), far = []; for (let i = 0; i < N; i++) if (S.D[i] > 85 && S.D[i] < 125 && Math.cos(bearing(m, i) - bearing(S.src, m)) < .5) far.push(i); if (m !== undefined && far.length) path = [...pathTo(A.via, m), ...pathTo(B.via, far[Math.floor(r() * far.length)])]; }
    const v = S.o.fug * (.75 + .25 * r()), edges = [], pts = [], cams = []; let x = S.seen0;
    for (const k of path) { const d = w[k] / v, L = shape(k), s = [0]; edges.push([k, x]); for (let j = 1; j < L.length; j++) s.push(s[j - 1] + dist(L[j - 1][1], L[j - 1][0], L[j][1], L[j][0])); const all = s[s.length - 1] || 1; L.forEach((q, j) => { if (j || !pts.length) pts.push([q[0], q[1], x + d * s[j] / all]); });
      for (const i of camOn && camOn.get(k) || []) { let m = INF, f = 0; L.forEach((q, j) => { const z = dist(q[1], q[0], camAt[i][1], camAt[i][2]); if (z < m) { m = z; f = s[j] / all; } }); if (!cams.some(c => c.i === i)) cams.push({ i, t: x + d * f, head: bearing(from[k], to[k]) }); } x += d; }
    if (!bare) cams.forEach(facing);
    return { edges, pts, cams: cams.sort((a, b) => a.t - b.t), end: x };
  }

  // 현장 보고를 반영한다. team: 번호별 늦어진(빨라진) 분, cop: 경찰차별 실제 준비 시각, out/copOut: 쓸 수 없는 팀과 경찰차
  function adjust(x) {
    const gone = new Set(x.out), lost = new Set(x.copOut), move = p => { let q = p; const d = x.team[p.team];
      if (p.team != null && gone.has(p.team)) q = { ...q, team: p.who !== undefined ? undefined : null, arrive: null }; else if (p.team != null && d) q = { ...q, arrive: q.arrive + d };
      if (q.cop && q.cop.id) q = { ...q, cop: lost.has(q.cop.id) ? null : x.cop[q.cop.id] === undefined ? q.cop : { ...q.cop, arrive: x.cop[q.cop.id] } }; return q; };
    S.posts = S.posts.map(move); S.pending = S.pending.map(move); S.small = S.small.map(move); S.out = gone; S.releaseAt = x.releaseAt;
    for (const i in x.team) { const L = S.teams[i].legs, l = L[L.length - 1], d = x.team[i]; if (l && d) L[L.length - 1] = { ...l, at: l.at.map(a => a + d), nodes: l.nodes.map(([v, a]) => [v, a + d]) }; }
    S.cops = S.cops.filter(c => !lost.has(c.id)); for (const c of S.cops) if (x.cop[c.id] !== undefined) c.ready = x.cop[c.id];
  }
  // 사람이 알려 준 팀 위치를 넣는다. 명령은 그대로 두고 도착 시각만 새 위치에서 다시 구한다
  // list: [{i: 팀 번호, lat, lon, go, eta, est}]. go: 맡은 길목으로 계속 간다, 아니면 그 자리에 머물러 맡은 길목이 빈다
  // eta: 사람이 적은 도착 시각(없으면 계산). 지난 시각이면 그때 도착한 것으로 본다. est: 위치는 확인한 것이 아니라 계산값이다
  const AT_POST = .5;                                 // 길목에서 이 거리(km) 안이면 도착한 것으로 본다
  function place(t, list) {
    const done = [], name = i => S.teams[i].id;
    for (const { i, lat: la, lon: lo } of list) { const v = nearest(la, lo); if (!S.teams[i]) return { fail: true, t, why: "없는 팀입니다." }; if (dist(la, lo, lat[v], lon[v]) > 5) return { fail: true, t, why: `"${name(i)}" 위치가 큰길에서 5km 넘게 떨어져 있습니다. 위치를 확인하세요.` }; }
    for (const { i, lat: la, lon: lo, go, eta = null, est = false } of list) {
      const team = S.teams[i], last = team.legs[team.legs.length - 1], base = units[team.unit], here = [lo, la];
      const from0 = last ? last.xy[0] : [base.lon, base.lat], ready = last ? last.at[0] : (S.o.issued || 0) + base.prep, wait = ready > t && dist(la, lo, from0[1], from0[0]) < 1 ? ready : t;   // 아직 출발 전인 자리 근처면 준비가 끝난 뒤에, 처음 계산과 같은 곳에서 떠난다
      const v = wait > t ? (last ? last.nodes[0][0] : base.node) : nearest(la, lo), walk = wait > t ? 0 : dist(la, lo, lat[v], lon[v]) / 30 * 60;
      const mine = p => p.team === i, p = S.posts.find(mine) || S.pending.find(mine), s = S.small.find(mine), goal = p ? p.at ?? from[p.k] : s && s.at >= 0 ? s.at : -1, stand = z => ({ xy: [here], at: [t], nodes: [[v, z]] }), put = x => { const f = q => mine(q) ? { ...q, ...x } : q; S.posts = S.posts.map(f); S.pending = S.pending.map(f); };
      const spot = p ? [lat[goal], lon[goal]] : s ? [s.lat, s.lon] : null, near = spot && (dist(la, lo, spot[0], spot[1]) < AT_POST || !!p && dist(la, lo, p.lat, p.lon) < AT_POST);
      if (go && goal >= 0 && eta !== null) {
        const small = s && [s.lat, s.lon], end = [lon[goal], lat[goal]], set = (x, y) => { if (p) put(x); else S.small = S.small.map(q => mine(q) ? { ...q, arrive: eta, ok: eta <= q.due, eta: true } : q); team.legs.push(y); };
        if (eta <= t) { set({ arrive: eta, depart: null, stay: true, hold: false, est: false, eta: true }, { xy: [end], at: [t], nodes: [[goal, t]] }); done.push({ i, how: "at", at: eta, est, k: p ? p.k : null, small }); continue; }
        const go0 = eta > wait + 1 ? wait : t, r = dijkstra([[v, 0]], S.o.arm, INF, wa), l = leg(r.via, r.D, goal), full = l.at[l.at.length - 1] || 1, f = a => go0 + (eta - go0) * Math.min(1, a / full); if (l.xy.length < 2) { l.xy = [end]; l.at = [full]; }
        set({ arrive: eta, depart: go0, stay: false, hold: false, due: p && (p.due ?? p.enemy), est: false, eta: true }, { xy: [here, ...l.xy], at: [go0, ...l.at.map(f)], nodes: [...l.nodes.slice(0, -1).map(([n, a]) => [n, f(a)]), [goal, eta]] }); done.push({ i, how: "go", at: go0, est, eta: true, k: p ? p.k : null, small }); continue;
      }
      // 계산한 위치(est)만으로는 도착했다고 하지 않는다
      if (go && near && !est) { if (p) put({ arrive: t, depart: null, stay: true, hold: false, est: false, eta: false }); else S.small = S.small.map(q => mine(q) ? { ...q, eta: false, arrive: t, ok: t <= q.due } : q); team.legs.push({ xy: [here], at: [t], nodes: [[goal, t]] }); done.push({ i, how: "at", k: p ? p.k : null, small: s && [s.lat, s.lon] }); continue; }
      if (!go || goal < 0) { if (p) put({ team: null, arrive: null, depart: null, stay: false, hold: false, eta: false }); if (s) S.small = S.small.map(q => mine(q) ? { ...q, team: undefined, arrive: null, ok: false } : q); team.legs.push(stand(Math.max(wait, t + walk))); done.push({ i, how: "here" }); continue; }
      const r = dijkstra([[v, wait + walk]], S.o.arm, INF, wa); if (!(r.D[goal] < INF)) return { fail: true, t, why: `"${name(i)}" 위치에서 맡은 길목까지 이어지는 길을 찾지 못했습니다.` };
      const l = leg(r.via, r.D, goal), end = last ? Math.max(0, last.nodes[last.nodes.length - 1][1] - last.at[last.at.length - 1]) : 0; l.xy.unshift(here); l.at.unshift(wait); if (s) l.nodes[l.nodes.length - 1][1] += end;
      if (p) put({ arrive: r.D[goal], depart: wait, stay: false, hold: false, eta: false, due: p.due ?? p.enemy, est: guess(r.via, goal) }); else { const a = r.D[goal] + end; S.small = S.small.map(q => mine(q) ? { ...q, eta: false, arrive: a, ok: a <= q.due } : q); }
      team.legs.push(l); done.push({ i, how: wait > t ? "wait" : "go", at: wait, est, k: p ? p.k : null, small: s && [s.lat, s.lon] });
    }
    return { t, posts: S.posts, wait: S.pending, small: S.small, teams: S.teams, done, ...worth() };
  }
  function worth() {                                  // 바뀐 도착 시각으로 다시 센 유력 경로 차단 비율과 가장 먼저 만날 곳
    const R = S.R || [], ok = new Set(S.posts.filter(p => Math.min(p.arrive ?? INF, p.cop ? p.cop.arrive : INF) <= (p.enemy ?? INF)).map(p => p.k)); return { pct: R.length ? R.filter(q => q.some(k => ok.has(k))).length / R.length * 100 : 0, meet: R.length ? meet(S.posts, R, S.D) : null };
  }
  // 뚫린 길목(open)에 남는 팀을 보낸다. 제시간에 닿는 팀이 있을 때만 바꾸고 나머지 길목은 건드리지 않아, 지금보다 나빠지지 않는다
  function fill(t, open, out) {
    const gap = S.posts.filter(p => open.includes(p.k)), busy = new Set([...S.posts.filter(p => !p.extra && !open.includes(p.k)), ...S.pending, ...S.small].map(p => p.team).filter(x => x != null)), free = S.teams.map((_, i) => i).filter(i => !busy.has(i) && !out.includes(i)), done = [];
    const no = { fail: true, t, why: "뚫린 길목에 도주자보다 먼저 닿을 수 있는 남는 팀이 없습니다. 지금 명령을 그대로 둡니다." }; if (!gap.length || !free.length) return no;
    const same = new Map(), run = free.map(i => { const [v, a] = where(t, S.teams[i]), q = v + "|" + a; if (!same.has(q)) same.set(q, { a, r: dijkstra([[v, a + 5]], S.o.arm, INF, wa) }); return same.get(q); }), enemy = gap.map(p => p.enemy ?? INF), ofP = assign(run.map(x => gap.map(p => x.r.D[from[p.k]])), enemy, gap.map(p => p.share || 0));
    const sent = new Map(); gap.forEach((p, j) => { const x = ofP[j]; if (x >= 0 && free[x] !== p.team && run[x].r.D[from[p.k]] <= enemy[j]) sent.set(p.k, x); }); if (!sent.size) return no; const moved = new Set([...sent.values()].map(x => free[x])), off = [];
    S.posts = S.posts.map(p => { const x = sent.get(p.k); if (x === undefined) return moved.has(p.team) ? { ...p, team: null, arrive: null, depart: null, stay: false } : p; if (p.team !== null && !moved.has(p.team)) off.push(p.team);
      const { a, r } = run[x]; S.teams[free[x]].legs.push(leg(r.via, r.D, from[p.k])); done.push({ i: free[x], how: "sent", k: p.k }); return { ...p, team: free[x], arrive: r.D[from[p.k]], depart: a + 5, stay: false, hold: false, eta: false, due: p.enemy ?? p.due, est: guess(r.via, from[p.k]) }; });
    for (const i of off) { const [v, a] = where(t, S.teams[i]); S.teams[i].legs.push({ xy: [[lon[v], lat[v]]], at: [a], nodes: [[v, a]] }); done.push({ i, how: "here" }); }
    return { t, posts: S.posts, wait: S.pending, small: S.small, teams: S.teams, done, ...worth() };
  }
  // ───────── 고속도로에서 포착했을 때: 앞쪽 나들목마다 언제 빠질 수 있고, 어디를 보고, 어디를 막는가 ─────────
  // 보낼 수 있는 팀: 맡은 곳이 없거나, 맡은 길목에 어차피 도주자보다 늦는 팀
  function idle(out = []) { const b = new Set([...S.posts.filter(p => p.enemy == null || p.arrive <= p.enemy), ...S.pending, ...S.small].map(p => p.team).filter(x => x != null)); return S.teams.map((_, i) => i).filter(i => !b.has(i) && !out.includes(i) && !(S.out && S.out.has(i))); }
  let offHigh = null;                                 // 고속도로가 아닌 구간을 막은 벽
  function exits(t, out = []) {
    const k0 = S.ahead; if (k0 == null || cls[k0] !== 0) return []; if (!leave) straight(k0, 1, () => {}); if (!offHigh) offHigh = Uint8Array.from(cls, c => c > 0 ? 1 : 0);
    const fug = S.o.fug, t0 = S.seen0, slow = a => t0 + (a - t0) / .7, back = edgeMin.get(to[k0] * N + from[k0]), keep = back === undefined ? 0 : offHigh[back]; if (back !== undefined) offHigh[back] = 1;
    const { D, via } = dijkstra([[to[k0], t0 + w[k0] / fug / 2]], fug, t + 40, w, offHigh); if (back !== undefined) offHigh[back] = keep;
    const name = k => /고속도로/.test(nameOf(k)) ? nameOf(k) : "", head = k => bearing(from[k], to[k]), found = [];
    for (let v = 0; v < N; v++) { if (!(D[v] <= t + 40) || !leave[v].some(k => cls[k] > 0)) continue; const path = pathTo(via, v); if (!path.length) path.push(k0);   // 고속도로가 여기서 끝나고 일반 도로로 이어진다
      // 진출로를 돌아 같은 고속도로를 거꾸로 타는 경로는 뺀다
      let main = -1, turn = false; const last = new Map([[name(k0), head(k0)]]); for (const k of path) { const n = name(k); if (!n) continue; main = k; const h = head(k); if (last.has(n) && Math.cos(h - last.get(n)) < 0) { turn = true; break; } last.set(n, h); } if (turn) continue;
      found.push({ v, k: path[path.length - 1], main: main < 0 ? k0 : main, from: D[v], to: slow(D[v]), km: path.reduce((a, k) => a + km[k], 0) }); }
    found.sort((a, b) => a.from - b.from); let list = []; for (const x of found) if (!list.some(y => dist(lat[x.v], lon[x.v], lat[y.v], lon[y.v]) < 2)) list.push(x);
    const R = S.R || [], hits = new Map(); for (const p of R) { const i = p.findIndex((k, j) => cls[k] > 0 && j > 0 && cls[p[j - 1]] === 0); if (i < 0) continue; const v = from[p[i]]; let b = null, m = 2; for (const x of list) { const d = dist(lat[v], lon[v], lat[x.v], lon[x.v]); if (d < m) { m = d; b = x; } } if (b) hits.set(b, (hits.get(b) || 0) + 1); }
    for (const x of list) x.share = R.length ? (hits.get(x) || 0) / R.length * 100 : 0;
    const line = new Set(); straight(k0, 90, k => line.add(nameOf(k))); list = list.map((x, i) => [x, x.share + (line.has(nameOf(x.main)) ? 2 : 0) - i * .4]).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([x], i) => { x.top = i < 5; return x; }).sort((a, b) => a.from - b.from);   // 유력한 곳과 가까운 곳 10군데
    const free = idle(out), same = new Map(), legs = free.map(i => { const [v, a] = where(t, S.teams[i]), q = v + "|" + a; if (!same.has(q)) same.set(q, dijkstra([[v, a + 5]], S.o.arm, t + 90, wa).D); return same.get(q); }), camsOf = k => camOn && camOn.get(k) || [], taken = new Set();
    return list.map(x => { const held = S.posts.find(p => p.team !== null && p.arrive <= (p.enemy ?? INF) && dist(lat[from[p.k]], lon[from[p.k]], lat[x.v], lon[x.v]) < 1.5);
      // 나온 뒤 갈래마다 처음 만나는 카메라 (고속도로 카메라는 빼고)
      const Q = dijkstra([[x.v, x.from]], fug, x.from + 15), first = new Map(), done = new Map(), ord = []; for (const [k, L] of camOn || []) if (cls[k] > 0 && L.size !== 0 && Q.D[from[k]] < x.from + 15) ord.push([k, Q.D[from[k]] + w[k] / fug / 2]); ord.sort((a, b) => a[1] - b[1]);
      const seenUp = v => { const trail = []; let r = false; while (v !== x.v && via1(v) >= 0) { if (done.has(v)) { r = done.get(v); break; } trail.push(v); const k = via1(v); if (camHit.has(k)) { r = true; break; } v = from[k]; } for (const q of trail) done.set(q, r); return r; }, via1 = v => Q.via[v], camHit = new Set();
      for (const [k, a] of ord) { if (first.size >= 5) break; done.clear(); if (seenUp(from[k])) continue; camHit.add(k); const c = [...camsOf(k)][0]; if (!first.has(c)) first.set(c, a); }
      const cams = [...first].map(([i, a]) => ({ i, from: a - .5, to: slow(a) + 3 }));
      // 나들목을 지나쳐 계속 달리면 처음 만나는 고속도로 카메라: 여기에 안 나타나면 빠졌을 수 있다
      let next = null, run = x.main === k0 ? t0 - w[k0] / fug / 2 : D[to[x.main]] - w[x.main] / fug; straight(x.main, 30, k => { run += w[k] / fug; if (!next && k !== x.main && cls[k] === 0) for (const c of camsOf(k)) { next = { i: c, from: run - .5, to: slow(run) + 2 }; break; } });
      let team = null, arrive = INF; free.forEach((i, j) => { if (!taken.has(i) && legs[j][x.v] < arrive) { arrive = legs[j][x.v]; team = i; } }); const ok = !held && team !== null && arrive <= x.from - 1; if (ok) taken.add(team);
      const road = leave[x.v].filter(e => cls[e] > 0).sort((a, b) => cls[a] - cls[b])[0], q = describe(road); return { k: x.k, lat: lat[x.v], lon: lon[x.v], town: q.town, road: q.road, ref: q.ref, high: nameOf(x.main), top: x.top, km: x.km, from: x.from, to: x.to, share: x.share, held: held ? held.team : null, team: ok ? team : null, arrive: ok ? arrive : null, cams, next }; });
  }
  // 남는 팀(또는 맡은 길목에 늦는 팀)을 새 길목에 세운다. 다른 팀과 길목은 그대로 둔다. list: [{i: 팀, k: 구간}]
  function guard(t, list) {
    const done = []; for (const { i, k } of list) { if (!idle().includes(i)) return { fail: true, t, why: "그 팀은 이미 다른 곳을 맡고 있습니다." }; const [v, a] = where(t, S.teams[i]), r = dijkstra([[v, a + 5]], S.o.arm, INF, wa), x = to[k], b = r.D[x];   // 진출로가 일반 도로와 만나는 교차로에 선다
      if (!(b < INF)) return { fail: true, t, why: "그 자리까지 이어지는 길을 찾지 못했습니다." };
      const enemy = S.D && S.D[x] < INF ? S.D[x] : null; S.teams[i].legs.push(leg(r.via, r.D, x)); const road = (leave ? leave[x] : []).filter(q => cls[q] > 0).sort((p, q) => cls[p] - cls[q])[0]; S.posts = [...S.posts.map(p => p.team === i ? { ...p, team: null, arrive: null, depart: null, stay: false, hold: false, eta: false } : p), post(k, { ...(road === undefined ? {} : describe(road)), at: x, share: S.R ? through(k, S.R) : 0, due: enemy, enemy, team: i, arrive: b, depart: a + 5, stay: false, cop: null, hold: false, extra: true, est: guess(r.via, x) })]; done.push({ i, how: "sent", k }); }
    return { t, posts: S.posts, wait: S.pending, small: S.small, teams: S.teams, done, ...worth() };
  }
  const copy = s => s && ({ ...s, cops: s.cops.map(c => ({ ...c })), teams: s.teams.map(t => ({ ...t, legs: t.legs.slice() })) }), snapshot = () => copy(S);
  return { N, M, setTraffic, roads, start, sight, advance, place, fill, exits, guard, standby, trial, facing, camEdges: () => [...camOn].flatMap(([k, L]) => [k, Math.min(4, L.size)]), mix: x => { MIX = x; }, nearest, minCut, dijkstra, outside, snapshot, congestion, adjust, setCams, look, reach, predict, runaway, restore: s => { S = copy(s); }, state: () => S, from, to, lat, lon };
}
if (typeof module !== "undefined") module.exports = createEngine;
