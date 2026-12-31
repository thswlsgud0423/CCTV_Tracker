// 교차 평가: 성향이 다른 도주자 여럿을 같은 배치에 부딪혀 몇 %를 막는지 센다 (van Droffelaar 외 2025의 방법).
// 사용법: node tools/cross.js 도시 부대당팀수 카메라목록.json 엔진 [포착 뒤 비교할 도주자 수] [첫 씨앗]
const fs = require('fs'), path = require('path'), J = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'));
const [city, per, camFile, eng, many = '4', seed0 = '1'] = process.argv.slice(2), C = { 광주: [35.1595, 126.8526], 여수: [34.7604, 127.6622], 목포: [34.8118, 126.3922], 순천: [34.9506, 127.4872], 정읍: [35.57, 126.856], 나주: [35.0158, 126.7108] };
const cams = JSON.parse(fs.readFileSync(camFile, 'utf8')).map(c => c.slice(0, 3)), G = J('graph.json'), P = J('places.json'), N = J('narrow.json'), T = J('traffic_sample.json').s, load = f => { const e = require(path.isAbsolute(f) ? f : path.join(__dirname, f))(G, P, N); e.setTraffic(T); e.setCams(cams); return e; };
const [lat, lon] = C[city], o = { lat, lon, gap: 10, inner: 20, fug: 1.1, arm: .85, move: 2, issued: 0, units: P.units.map(u => ({ name: u[0], lat: u[1], lon: u[2], prep: 15, teams: +per })), police: [] };
const e = load(eng), f = load('../static/engine.js'); if (f.mix) f.mix(false); f.start(o); const p0 = e.start(o), s0 = e.snapshot(), at = q => q.team === null ? Infinity : q.arrive, T0 = Date.now();
const hit = (p, run, t0 = -99) => { const m = new Map(p.posts.map(q => [q.k, at(q)])); for (const [k, t] of run.edges) if (t >= t0 && m.has(k) && m.get(k) <= t) return t; return null; };
for (const mode of ['normal', 'bend', 'cool', 'hot']) {
  const arg = mode === 'normal' ? false : mode === 'bend' ? true : mode, runs = []; for (let n = 0; n < 60 && runs.length < 40; n++) { const r = f.runaway(+seed0 + n * 7919, arg, true); if (!r.fail) runs.push(r); }
  let one = 0; for (const r of runs) if (hit(p0, r) !== null) one++; console.log(`시작 ${mode} ${one} ${runs.length}`);
  let n = 0, got = 0, sum = 0; for (const r of runs) { if (n >= +many || Date.now() - T0 > 70000) break; const c = r.cams.find(c => c.t > 12); if (!c || hit(p0, { edges: r.edges.filter(x => x[1] < c.t + 10) }) !== null) continue; f.facing(c); e.restore(s0); const x = e.sight(c.t + 10, c.lat, c.lon, 10, c.way); if (x.fail) continue; n++; const h = hit(x, r, c.t + 10); if (h !== null) { got++; sum += h; } }
  console.log(`포착 ${mode} ${got} ${n} ${sum.toFixed(1)}`);
}
