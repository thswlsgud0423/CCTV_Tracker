// 시뮬레이션 성적: 화면과 같은 규칙으로 가상 도주 차량을 여러 번 돌려 몇 번 잡는지 센다.
// 사용법: node tools/sim.js 도시 횟수 포착지연(분|off) 경찰차수(0이면 경찰 없음) 카메라목록.json [엔진경로] [첫 씨앗] [팀수] [도주자: 비움|bend|cool|hot] [1: 고속도로 포착 뒤 나들목에 남는 팀을 세움]
const fs = require('fs'), path = require('path'), J = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8'));
const [city = '광주', num = '10', lagA = '10', cops = '4', camFile, eng = '../static/engine.js', seed0 = '1', teams = '90', bend = '', spare = '0'] = process.argv.slice(2);
const C = { 광주: [35.1595, 126.8526], 여수: [34.7604, 127.6622], 목포: [34.8118, 126.3922], 순천: [34.9506, 127.4872], 정읍: [35.57, 126.856], 나주: [35.0158, 126.7108] };
const e = require(path.isAbsolute(eng) ? eng : path.join(__dirname, eng))(J('graph.json'), J('places.json'), J('narrow.json')); e.setTraffic(J('traffic_sample.json').s);
if (camFile) e.setCams(JSON.parse(fs.readFileSync(camFile, 'utf8')).map(c => c.slice(0, 3)));
const [lat, lon] = C[city], lag = lagA === 'off' ? null : +lagA, at = q => Math.min(q.arrive ?? Infinity, q.cop ? q.cop.arrive : Infinity), rows = [];
const T0 = Date.now(), o0 = { lat, lon, gap: 10, inner: 20, fug: 1.1, arm: .85, move: 2, teams: +teams, prep: 15, pprep: 4, cops: +cops, issued: 0, ...(+cops ? {} : { units: J('places.json').units.map((u, i) => ({ name: u[0], lat: u[1], lon: u[2], prep: 15, teams: Math.max(1, Math.floor(+teams / 18)) })), police: [] }) }, p0 = e.start(o0), s0 = e.snapshot();
// 도주자는 늘 같은 엔진으로 만들어, 비교하는 엔진끼리 똑같은 도주자를 쫓게 한다
const f = require('../static/engine.js')(J('graph.json'), J('places.json'), J('narrow.json')); f.setTraffic(J('traffic_sample.json').s); if (camFile) f.setCams(JSON.parse(fs.readFileSync(camFile, 'utf8')).map(c => c.slice(0, 3))); f.mix(false); f.start(o0);
for (let n = 0; n < +num; n++) { if (Date.now() - T0 > 50000) break;
  e.restore(s0); const run = f.runaway(+seed0 + n * 7919, bend === 'cool' || bend === 'hot' ? bend : !!bend, true); if (run.fail) continue; const P = [{ ...p0, t: 0 }]; let seen = 0, got = null, log = [];
  const phaseAt = t => { let p = P[0]; for (const x of P) if (x.t <= t) p = x; return p; };
  for (let now = 0; now < run.end; now++) {
    // 이 1분 안에 막힌 길목에 닿았는가
    for (const [k, t] of run.edges) { if (t > now) break; const p = phaseAt(Math.max(0, t)), q = [...p.posts, ...(t < p.releaseAt ? p.wait || [] : [])].find(q => q.k === k && at(q) <= t); if (q) { got = { t, q, p }; break; } }
    if (got) break;
    if (lag !== null) { const c = [...run.cams].reverse().find(c => c.t <= now - lag && c.t >= seen + 15); if (c) { f.facing(c); const r = e.sight(now, c.lat, c.lon, now - c.t, c.way); seen = c.t; if (!r.fail) { if (+spare) { const L = e.exits(now).filter(x => x.team !== null); if (L.length) { const g = e.guard(now, L.map(x => ({ i: x.team, k: x.k }))); if (!g.fail) { r.posts = g.posts; log.push(`나들목${L.length}`); } } } P.push(r); log.push(`${Math.round(now)}분:${r.partial ? '유력' + Math.round(r.partial.pct) : r.same ? '유지' : '닫힘' + r.need}${r.partial || r.same ? '/새' + r.fresh : ''}`); } } }
  }
  rows.push(got ? got.t : null); if (!n) console.log('첫 계산', ((Date.now() - T0) / 1000).toFixed(0) + '초', '필요', p0.partial ? p0.partial.need : p0.need); console.log(`${city} #${n} ${got ? '검거 ' + Math.round(got.t) + '분 ' + (got.q.cop && got.q.cop.arrive <= got.t ? '경찰' : '군') : '도주 ' + Math.round(run.end) + '분'} 카메라 ${run.cams.length} | ${p0.partial ? '시작유력' + Math.round(p0.partial.pct) : '시작닫힘'} ${log.join(' ')}`);
}
const ok = rows.filter(x => x !== null).sort((a, b) => a - b);
console.log(`합계 ${city} 지연 ${lagA} 경찰 ${cops} 팀 ${teams}: 검거 ${ok.length}/${rows.length}, 중간 검거 시각 ${ok.length ? Math.round(ok[ok.length >> 1]) : '-'}분 (${((Date.now() - T0) / 1000).toFixed(0)}초)`);
