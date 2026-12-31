// 검증: 길목마다 실제 차단 시각을 넣고, 모든 길목을 아는 도주자가 빠져나갈 길을 따로 찾는다. 사용법: node tools/test.js [광주|여수|목포|순천]
const fs = require('fs'), mk = require('../static/engine.js'), J = f => JSON.parse(fs.readFileSync(__dirname + '/../data/' + f, 'utf8'));
const g = J('graph.json'), traffic = J('traffic_sample.json').s, nar = J('narrow.json'), e = mk(g, J('places.json'), nar); e.setTraffic(traffic);
const C = { 광주: [35.16, 126.79, 35.36, 127.09, 35.38, 127.12], 여수: [34.76, 127.66, 34.95, 127.45, 34.96, 127.42], 목포: [34.81, 126.42, 34.9, 126.6, 34.92, 126.62], 순천: [34.95, 127.49, 35.15, 127.4, 35.17, 127.38] };
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  통과' : '  실패', n, x); };
const w = new Float64Array(e.M); for (let k = 0; k < e.M; k++) w[k] = g.e[6 * k + 2] / 1000;
for (let i = 0; i + 1 < traffic.length; i += 2) w[traffic[i]] = Math.max(1e-5, g.e[6 * traffic[i] + 3] / 100 / Math.min(120, Math.max(5, traffic[i + 1])) * 60);
const la1 = e.lat.reduce((a, b) => Math.max(a, b)), lo1 = e.lon.reduce((a, b) => Math.max(a, b)), out = [...Array(e.M).keys()].reduce((m, k) => ((m[e.from[k]] ||= []).push(k), m), []);
function escapeTime(src, t0, blocks) {              // 차단 시각을 지키는 단순 라벨 수정 탐색 (엔진의 다익스트라와 별개 구현)
  const D = new Float64Array(e.N).fill(Infinity), q = [src], inq = new Uint8Array(e.N); D[src] = t0; let best = Infinity;
  for (let h = 0; h < q.length; h++) { const u = q[h]; inq[u] = 0; for (const k of out[u] || []) { if (blocks.has(k) && D[u] >= blocks.get(k)) continue; const t = D[u] + w[k] / 1.1; if (t < D[e.to[k]] - 1e-9) { D[e.to[k]] = t; if (!inq[e.to[k]]) { inq[e.to[k]] = 1; q.push(e.to[k]); } } } }
  for (let i = 0; i < e.N; i++) if (e.lat[i] > la1 - .03 || e.lon[i] > lo1 - .03) best = Math.min(best, D[i]); return best;
}
// 큰길과 좁은 길을 합친 도로망에서 다시 찾는다. 좁은 길 길목은 해당 방향 진입을, 큰길 길목은 250m 안을 함께 막는다
const eid = new Map(); for (let k = 0; k < e.M; k++) eid.set(e.from[k] * e.N + e.to[k], k);
const nn = nar.n.length / 2, nadj = Array.from({ length: nn }, () => []), hook = new Map();
for (let i = 0; i < nar.e.length; i += 4) { const [a, b, m, tr] = nar.e.slice(i, i + 4), t = m / 1000 / (tr ? 15 : 25) * 60; nadj[a].push([b, t]); nadj[b].push([a, t]); }
const enter = new Map(); for (let i = 0; i < nar.at.length; i += 4) { const [p, a, b, f] = nar.at.slice(i, i + 4); hook.set(p, [a, b, f / 1000]); for (const x of new Set([a, b])) { if (!enter.has(x)) enter.set(x, []); enter.get(x).push(p); } }
function escapeAll(src, t0, B, small, posts) {
  const D = new Float64Array(e.N + nn).fill(Infinity), nb = new Map(), shut = new Map(); D[src] = t0; const q = [src], inq = new Uint8Array(e.N + nn), put = (v, t) => { if (t < D[v] - 1e-9) { D[v] = t; if (!inq[v]) { inq[v] = 1; q.push(v); } } };
  for (const s of small) for (const [u, v] of s.edges) nb.set(u * nn + v, s.arrive ?? Infinity);
  for (let i = 0; i < nn; i++) for (const p of posts) if (Math.abs(p.lat - nar.n[2 * i] / 1e5) < .0023 && Math.abs(p.lon - nar.n[2 * i + 1] / 1e5) < .0028) shut.set(i, Math.min(shut.get(i) ?? Infinity, B.get(p.k)));
  const part = (a, b, f, t, x) => { if (a === b) return x === a ? t : Infinity; const k = x === a ? eid.get(a * e.N + b) : eid.get(b * e.N + a); if (k === undefined || (B.has(k) && t >= B.get(k))) return Infinity; return t + w[k] / 1.1 * (x === a ? f : 1 - f); };
  for (let h = 0; h < q.length; h++) { const u = q[h], d = D[u]; inq[u] = 0;
    if (u < e.N) { for (const k of out[u] || []) if (!(B.has(k) && d >= B.get(k))) put(e.to[k], d + w[k] / 1.1); for (const p of enter.get(u) || []) { const [a, b, f] = hook.get(p); put(e.N + p, part(a, b, f, d, u)); } }
    else { const p = u - e.N; if (shut.has(p) && d >= shut.get(p)) continue; for (const [v, t] of nadj[p]) if (!(d >= (nb.get(p * nn + v) ?? Infinity))) put(e.N + v, d + t);
      if (hook.has(p)) { const [a, b, f] = hook.get(p); if (a === b) put(a, d); else { const k1 = eid.get(b * e.N + a), k2 = eid.get(a * e.N + b); if (k1 !== undefined) put(a, d + w[k1] / 1.1 * f); if (k2 !== undefined) put(b, d + w[k2] / 1.1 * (1 - f)); } } } }
  let best = Infinity; for (let i = 0; i < e.N; i++) if (e.lat[i] > la1 - .03 || e.lon[i] > lo1 - .03) best = Math.min(best, D[i]); return best;
}
const blocks = ps => new Map(ps.map(p => [p.k, Math.min(p.arrive ?? Infinity, p.cop ? p.cop.arrive : Infinity)]));
const c = C[process.argv[2] || '광주'], o = { lat: c[0], lon: c[1], gap: 10, prep: 15, pprep: 4, cops: +(process.argv[3] || 4), inner: 20, fug: 1.1, arm: .85 };
const r = e.start({ ...o, teams: 90 }), src = e.nearest(c[0], c[1]);
ok('모든 길목이 60분 범위 바깥', r.posts.every(p => p.extra || p.enemy >= 60));
ok('한 팀은 한 길목만', new Set(r.posts.filter(p => p.team !== null).map(p => p.team)).size === r.posts.filter(p => p.team !== null).length);
ok('길목을 모두 시한에 막으면 탈출 불가', escapeTime(src, -10, new Map(r.posts.filter(p => !p.extra).map(p => [p.k, 60]))) === Infinity, r.need + '곳');
const miss = r.posts.filter(p => Math.min(p.arrive ?? 1e9, p.cop ? p.cop.arrive : 1e9) > p.enemy).length;
ok('실제 도착 시각 기준: 못 막은 길목이 없으면 탈출 불가, 있으면 탈출 가능', (escapeTime(src, -10, blocks(r.posts)) === Infinity) === (miss === 0), `못 막음 ${miss}`);
const s0 = e.snapshot(), few = e.start({ ...o, teams: 20 }); ok('20팀이면 빈틈 또는 부분 차단으로 표시', few.partial ? few.partial.need > 20 && few.partial.pct <= 100 : few.posts.filter(p => p.team === null).length === few.need - 20, `필요 ${few.need}`);
ok('빈틈보다 배정된 길목이 더 중요', !!few.partial || (() => { const a = few.posts.filter(p => p.team !== null).map(p => p.share), b = few.posts.filter(p => p.team === null).map(p => p.share); return a.reduce((x, y) => x + y) / a.length > b.reduce((x, y) => x + y) / b.length; })());
const f = e.advance(80); ok('빈틈이 있으면 전진을 거부', f.fail === true || few.posts.every(p => p.team !== null || p.cop), f.why || '경찰이 모두 선점');
e.restore(s0); let prev = r.need, prevPosts = r.posts;
[[75, 2], [105, 4]].forEach(([t, j]) => { const T0 = Date.now(), x = e.sight(t, c[j], c[j + 1]); console.log('  계산', ((Date.now() - T0) / 1000).toFixed(1) + '초, 구역 km', x.km && x.km.toFixed(0), '좁은 길', x.small ? x.small.length + '곳 못 막음 ' + x.small.filter(s => !s.ok).length : '안 봄', `| 군 이동 ${x.moved} 유지 ${x.posts.filter(p => p.stay).length} 경찰 이동 ${x.copMoved}${x.same ? ' (기존 포위망 유지)' : ''}`); if (x.fail) return ok('CCTV ' + t, false, x.why);
  ok(`CCTV ${t}분: 새 길목만으로 탈출 ${x.holes ? '가능(구멍 표시됨)' : '불가'}`, (escapeTime(e.nearest(c[j], c[j + 1]), t, blocks(x.posts)) === Infinity) === (x.holes === 0), `${prev}→${x.need}곳, 구멍 ${x.holes}, 닫힘 ${x.done.toFixed(0)}분`);
  if (x.small) { const no = x.small.filter(s => !s.ok).length, sr = e.nearest(c[j], c[j + 1]);
    ok(`  좁은 길 포함: 탈출 ${no || x.holes ? '가능(못 막는 길 표시됨)' : '불가'}`, (escapeAll(sr, t, blocks(x.posts), x.small, x.posts) === Infinity) === (no + x.holes === 0), `좁은 길 ${x.small.length}곳(${x.small.reduce((a, s) => a + s.ways, 0)}갈래), 못 막음 ${no}, 군 ${x.small.filter(s => s.team !== undefined).length}팀`);
    ok('  좁은 길을 안 막으면 탈출 가능(시험이 살아 있음)', x.small.length === 0 || escapeAll(sr, t, blocks(x.posts), [], x.posts) < Infinity); }
  ok('  유력 경로 3~5곳', x.partial || x.same || (x.likely.top.length >= 3 || x.likely.sum >= 90) && x.likely.top.length <= 5, `합 ${x.likely.sum.toFixed(0)}% 방향 ${x.heading} ` + x.likely.top.map(q => q.p.toFixed(0)).join('/'));
  if (!x.partial) { const was = new Map((prevPosts || []).map(p => [p.team, p.k])); ok('  유지 팀은 같은 길목 그대로', x.posts.every(p => !p.stay || p.team === null || was.get(p.team) === p.k)); }
  prevPosts = x.posts; prev = x.need; ok('  도착이 출발보다 빠른 팀 없음', x.posts.every(p => p.depart === null || p.arrive >= p.depart - 1e-6)); });
const before = e.snapshot().posts, a = e.advance(135);
if (a.fail) console.log('  전진 안 함:', a.why); else {
  ok('전진: 새 배치만으로 탈출 불가', escapeTime(e.nearest(c[4], c[5]), 135, new Map(a.posts.map(p => [p.k, -1]))) === Infinity, `${prev}→${a.need}곳`);
  ok('전진: 새 길목이 막히고 수색한 뒤에 기존 길목을 푼다', a.releaseAt >= Math.max(...a.posts.filter(p => p.depart !== null && !p.stay).map(p => p.arrive)) + 10, `닫힘 ${a.done.toFixed(0)}분, 해제 ${a.releaseAt.toFixed(0)}분`);
  ok('전진: 풀리는 팀은 기존 배치에 있던 팀', a.wait.every(p => before.some(q => q.k === p.k))); }
// 팀 위치 직접 수정: 명령은 그대로, 도착 시각만 새 위치에서 다시. 머무는 팀의 길목은 빈다
{ e.restore(s0); const on = r.posts.filter(p => p.team !== null && !p.extra), [A, B, X, Y] = on, u = i => r.units[r.teams[i].unit], from = k => [e.lat[e.from[k]], e.lon[e.from[k]]], z = from(X.k);
  const list = [{ i: A.team, lat: from(A.k)[0], lon: from(A.k)[1], go: true }, { i: B.team, lat: u(B.team).lat, lon: u(B.team).lon, go: true }, { i: X.team, lat: z[0], lon: z[1], go: false }, { i: Y.team, lat: u(Y.team).lat + .05, lon: u(Y.team).lon, go: true }];
  const q = e.place(5, list), at = k => q.posts.find(p => p.k === k); ok('위치 수정: 길목에 있는 팀은 도착', !q.fail && at(A.k).arrive === 5 && at(A.k).team === A.team, q.why || '');
  ok('  부대에서 준비 중인 팀은 도착 시각이 그대로', Math.abs(at(B.k).arrive - B.arrive) < .01 && Math.abs(at(B.k).depart - 15) < 1e-6, `${B.arrive.toFixed(1)}→${at(B.k).arrive.toFixed(1)}`);
  ok('  머무는 팀의 길목은 빈다', at(X.k).team === null && at(X.k).arrive === null); ok('  이미 떠난 팀은 지금 위치에서 다시', at(Y.k).arrive > 5 && at(Y.k).depart === 5, `${Y.arrive.toFixed(1)}→${at(Y.k).arrive.toFixed(1)}`);
  ok('  고치지 않은 팀은 그대로', on.slice(4).every(p => at(p.k).arrive === p.arrive && at(p.k).team === p.team)); ok('  앞 단계 자료는 바뀌지 않음', r.posts.find(p => p.k === X.k).team === X.team);
  const open = q.posts.filter(p => !p.extra && Math.min(p.arrive ?? 1e9, p.cop ? p.cop.arrive : 1e9) > p.enemy).map(p => p.k), snap = e.snapshot(), h = e.fill(6, [...open, X.k], []);
  if (h.fail) console.log('  보낼 남는 팀 없음:', h.why); else { const sent = h.done.filter(d => d.how === 'sent'); ok('  빈 곳 채우기: 보낸 팀은 도주자보다 먼저, 다른 길목은 그대로', sent.every(d => { const p = h.posts.find(p => p.k === d.k); return p.arrive <= p.enemy && p.depart >= 6; }) && h.posts.every(p => p.extra || sent.some(d => d.k === p.k) || open.includes(p.k) || p.k === X.k || p.team === at(p.k).team), `${sent.length}팀`);
    const used = h.posts.filter(p => p.team !== null).map(p => p.team); ok('  한 팀이 두 곳을 맡지 않음', new Set(used).size === used.length); } e.restore(snap);
  { const all = e.place(7, on.slice(0, 12).map(p => ({ i: p.team, lat: from(p.k)[0], lon: from(p.k)[1], go: false }))); ok('  길목을 비우면 차단 비율이 늘지 않음', !all.fail && all.pct <= q.pct + 1e-9, `${q.pct.toFixed(0)}→${all.pct.toFixed(0)}%`); e.restore(snap); }
  const s = e.sight(75, c[2], c[3]); ok('  다음 포착은 고친 위치에서 출발', !s.fail && s.posts.every(p => p.depart === null || p.arrive >= p.depart - 1e-6));
  { e.restore(s0); const y = e.place(20, [{ i: Y.team, lat: u(Y.team).lat, lon: u(Y.team).lon, go: true, eta: 50, est: true }, { i: B.team, lat: u(B.team).lat, lon: u(B.team).lon, go: true, eta: 18 }]), a = y.posts.find(p => p.k === Y.k), b = y.posts.find(p => p.k === B.k), l = y.teams[Y.team].legs.slice(-1)[0];
    ok('  직접 적은 도착 시각 그대로', a.arrive === 50 && a.eta && Math.abs(l.at[l.at.length - 1] - 50) < 1e-6 && l.at.every((x, i) => !i || x >= l.at[i - 1] - 1e-9)); ok('  지난 시각을 적으면 그때 도착', b.arrive === 18 && b.stay);
    const w = e.place(22, [{ i: Y.team, lat: l.xy[0][1], lon: l.xy[0][0], go: true, est: true }]).posts.find(p => p.k === Y.k); ok('  비우면 다시 계산한 시각', !w.eta && w.arrive !== 50 && w.arrive > 22, w.arrive.toFixed(1));
    // 부대 바로 옆 길목: 준비 중인 팀의 시각을 적었다 지워도 도착한 것으로 바뀌지 않는다
    e.restore(s0); const q = e.snapshot(), h = Y, home = { ...o }; const near = e.start({ ...home, issued: 0, police: [], units: [{ name: '옆', lat: h.lat, lon: h.lon, teams: 1, prep: 15 }] }).posts.find(p => p.team === 0);
    if (near) { const z = { i: 0, lat: h.lat, lon: h.lon, go: true, est: true }, one = e.place(2, [{ ...z, eta: 90 }]).posts.find(p => p.k === near.k), two = e.place(3, [z]).posts.find(p => p.k === near.k); ok('  준비 중인 팀은 시각을 지워도 도착 처리 안 함', one.arrive === 90 && !two.stay && Math.abs(two.arrive - near.arrive) < 2, `${near.arrive.toFixed(1)}→${two.arrive.toFixed(1)}`); }
    e.restore(q); }
  e.restore(s0); ok('  도로에서 먼 위치는 거절', e.place(5, [{ i: 0, lat: 34.0, lon: 125.0, go: false }]).fail === true); }
// 받은 CCTV 목록이 있든 없든 같은 명령이 나와야 한다 (새로고침·다시 보기)
{ const L = J('places.json').units.map(u => ({ name: u[0], lat: u[1], lon: u[2], teams: 1, prep: 0 })), q = { ...o, police: [], issued: 0, units: L }, run = () => { const a = e.start(q), b = e.sight(20, c[2], c[3], 5); return JSON.stringify([a, b].map(x => x.fail ? x.why : x.posts.map(p => [p.k, p.team, p.arrive]))); }, a = run(); e.setCams(Array.from({ length: 4000 }, (_, i) => { const v = (i * 7919) % e.N; return ['시험 ' + i, e.lat[v], e.lon[v]]; })); ok('CCTV 목록을 받기 전과 뒤의 명령이 같음', run() === a); }
// 고속도로 이탈: 목록의 나들목은 고속도로와 일반 도로가 만나는 곳이고, 남는 팀을 세워도 다른 배치는 그대로다
{ const L = J('places.json').units.map(u => ({ name: u[0], lat: u[1], lon: u[2], teams: 3, prep: 15 })); e.start({ ...o, police: [], issued: 0, units: L }); let k = -1, m = 1e9; for (let j = 0; j < g.e.length / 6; j++) if (g.e[6 * j + 4] === 0 && /고속도로/.test(g.names[g.e[6 * j + 5]]) && e.dijkstra) { const v = e.from[j], d = Math.hypot(e.lat[v] - c[0], (e.lon[v] - c[1]) * .82) * 111; if (d > 8 && d < m) { m = d; k = j; } }
  const v = e.from[k], u = e.to[k], x = e.sight(22, e.lat[v], e.lon[v], 6, { k, f: .5, head: Math.atan2((e.lon[u] - e.lon[v]) * .82, e.lat[u] - e.lat[v]), text: '' }), q = e.exits(22); ok('고속도로 이탈: 앞쪽 나들목을 찾음', !x.fail && q.length > 0, `${q.length}곳, 첫 곳 ${q.length && (q[0].from).toFixed(0)}분`);
  ok('  시간 순서와 범위가 맞음', q.every((a, i) => a.from > 16 && a.to >= a.from && (!i || a.from >= q[i - 1].from)) && q.every(a => { for (let j = 0; j < g.e.length / 6; j++) if (g.e[6 * j + 4] > 0 && e.lat[e.from[j]] === a.lat && e.lon[e.from[j]] === a.lon) return true; return false; }));
  const z = q.find(a => a.team !== null); if (z) { const e0 = new Set(e.state().posts.filter(p => p.team === null).map(p => p.k)), was = JSON.stringify(e.state().posts.filter(p => p.team !== z.team).map(p => [p.k, p.team, p.arrive])), y = e.guard(22, [{ i: z.team, k: z.k }]), s = y.posts && y.posts[y.posts.length - 1]; ok('  남는 팀을 세워도 다른 길목은 그대로', !y.fail && s.team === z.team && Math.abs(s.arrive - z.arrive) < .1 && s.lat === z.lat && s.lon === z.lon && y.posts.filter(p => p.team === z.team).length === 1 && JSON.stringify(y.posts.slice(0, -1).filter(p => p.team !== null || e0.has(p.k)).map(p => [p.k, p.team, p.arrive])) === was); ok('  맡은 팀은 다시 보내지 않음', e.guard(22, [{ i: z.team, k: z.k }]).fail === true); } }
// 대기 위치 추천: 부대 이름·팀 수는 그대로, 먼 부대보다 더 많이 막는다
{ const L = J('places.json').units.slice(0, 5).map(u => ({ name: u[0], lat: u[1], lon: u[2], teams: 3, prep: 15 })), q = { ...o, police: [], issued: 0 }, one = [{ lat: c[0], lon: c[1] }], y = e.standby(q, one, L); ok('대기 위치 추천: 부대와 팀 수 그대로', !y.fail && y.units.every((u, i) => u.name === L[i].name && u.teams === 3 && u.prep === 15 && u.lat > 33));
  const a = e.trial(q, one, L), b = e.trial(q, one, y.units); ok('  추천 위치가 지금보다 많이 막음', b.pct >= a.pct, `${a.pct.toFixed(0)}→${b.pct.toFixed(0)}%, 평균 ${a.t && a.t.toFixed(0)}→${b.t.toFixed(0)}분`);
  const two = [...one, { lat: c[2], lon: c[3] }], z = e.standby(q, two, L), m = e.trial(q, two, z.units); ok('  두 곳을 함께 지켜도 계산됨', !z.fail && m.each.length === 2, m.each.map(x => x.toFixed(0)).join('/')); }
// 실제 사용 조건: 직접 입력한 부대, 7분 늦은 명령, 보고 없는 팀, 고장 난 팀, 3분 지난 포착
{ const P = J('places.json'), base = { ...o, issued: 7, units: P.units.slice(0, 12).map((u, i) => ({ name: '중대' + u[0], lat: u[1], lon: u[2], teams: 4 + i % 3, prep: 10 + i })), police: P.police.slice(0, 48).map(u => ({ name: u[0] + '서', lat: u[1], lon: u[2], cars: 4, prep: 4 })) }, q = e.start(base);
  ok('실사용: 입력한 팀 수 그대로', q.teams.length === base.units.reduce((n, u) => n + u.teams, 0), q.teams.length + '팀');
  ok('실사용: 명령 시각과 준비시간 전에는 출발하지 않음', q.posts.every(p => p.team === null || (Math.abs(p.depart - 7 - base.units[q.teams[p.team].unit].prep) < 1e-9 && p.arrive >= p.depart)) && q.hubs.every(h => h.arrive === null || h.arrive >= 11));
  const on = q.posts.filter(p => p.team !== null), silent = on.slice(0, 5), broken = on[on.length - 1].team, cop = {}, team = {}; for (const c of e.state().cops) if (c.ready !== undefined) cop[c.id] = c.ready;
  for (const p of silent) team[p.team] = 80 - p.arrive; const mute = Object.keys(cop)[0]; if (mute) cop[mute] = 80;
  e.adjust({ team, cop, out: [broken], copOut: [], releaseAt: 0 }); const x = e.sight(75, c[2], c[3], 3); ok('실사용: 포착 계산', !x.fail, x.why || '');
  if (!x.fail) { const sr = e.nearest(c[2], c[3]), main = escapeTime(sr, 72, blocks(x.posts)) === Infinity, no = (x.small || []).filter(s => !s.ok).length;
    ok('실사용: 3분 먼저 달아난 도주자 기준으로도 표시가 맞음', main === (x.holes === 0) && (!x.small || (escapeAll(sr, 72, blocks(x.posts), x.small, x.posts) === Infinity) === (no + x.holes === 0)), `구멍 ${x.holes}, 좁은 길 못 막음 ${no}`);
    ok('실사용: 고장 난 팀은 쓰지 않음', x.posts.every(p => p.team !== broken) && (x.small || []).every(s => s.team !== broken));
    ok('실사용: 보고 없는 팀은 80분 전에 막은 것으로 치지 않음', x.posts.every(p => !silent.some(s => s.team === p.team) || p.arrive >= 80)); ok('실사용: 보고 없는 경찰은 쓰지 않음', !mute || x.posts.every(p => !p.cop || p.cop.id !== mute)); }
  const np = e.start({ ...base, police: [] }); ok('실사용: 경찰이 없어도 계산됨', !np.fail && np.hubs.every(h => !h.ok) && np.posts.every(p => !p.cop)); const y = e.sight(75, c[2], c[3], 0); ok('실사용: 경찰 없이 포착', y.fail ? !!y.why : true, y.why || `구멍 ${y.holes}`); }
// 한 부대 5팀뿐인 경우: 거절하지 않고, 정한 길목은 도주자보다 먼저 닿으며, 비율이 맞는지 본다
const pcts = [];
for (const n of [1, 5, 15]) { const row = []; pcts.push(row); const b = { ...o, issued: 1, units: [{ name: '1중대', lat: c[0] + .08, lon: c[1] + .03, teams: n, prep: 15 }], police: [] }, q = e.start(b), s1 = e.snapshot(), line = [`첫 단계 ${q.partial ? q.partial.pct.toFixed(0) + '%' : '둘러쌈'}`]; let good = !q.fail && q.posts.length > 0 && (!q.partial || !q.partial.fresh || q.posts.every(p => p.arrive <= p.enemy - 1.9));
  for (const [t, j] of [[20, 2], [45, 2], [75, 2]]) { e.restore(s1); const x = e.sight(t, c[j], c[j + 1]); if (x.fail) { good = false; line.push(x.why); continue; } const tm = x.posts.filter(p => p.team !== null).map(p => p.team);
    good = good && new Set(tm).size === tm.length && x.posts.filter(p => p.depart !== null && x.partial).every(p => p.arrive <= p.enemy - 1.9 && p.depart >= t) && (!x.partial || escapeTime(e.nearest(c[j], c[j + 1]), t, blocks(x.posts)) < Infinity || x.partial.pct > 95); row.push(x.partial ? x.partial.pct : 100); line.push(`${t}분 ${x.partial ? x.partial.pct.toFixed(0) + '%' : '둘러쌈'}`); }
  ok(`적은 팀(${n}팀)도 명령이 나옴`, good, line.join(', ')); }
ok('팀이 늘면 차단 비율이 나빠지지 않음(표본 오차 5%까지)', pcts.every((r, i) => !i || r.every((v, j) => v >= pcts[i - 1][j] - 5)));
// CCTV 확인 순서: 가짜 카메라를 도로 위에 두고, 가장 이른 통과 시각과 순서가 맞는지 본다
{ e.start({ ...o, teams: 90 }); e.sight(75, c[2], c[3], 20); const S = e.state(), mid = S.R.slice(0, 40).map((p, i) => p[Math.floor(p.length * (i % 9 + 1) / 10)]), L = mid.map((k, i) => [g.e[6 * k + 4] === 0 ? '[고속]' + i : '[국도]' + i, (e.lat[e.from[k]] + e.lat[e.to[k]]) / 2, (e.lon[e.from[k]] + e.lon[e.to[k]]) / 2]); const T0 = Date.now(); e.setCams(L); const x = e.look(75), ms = Date.now() - T0;
  ok('CCTV 확인 순서', x.length > 0 && x.every((q, i) => q.from >= 55 && q.to > q.from && q.from < 105 && q.p > 0 && q.p <= 100 && (!i || q.from >= x[i - 1].from)), `${x.length}곳, ${ms}ms, ` + x.slice(0, 5).map(q => q.from.toFixed(0) + '분 ' + q.p.toFixed(0) + '%').join(' '));
  const y = e.sight(100, c[2], c[3], 90); ok('90분 지난 포착도 계산됨', !y.fail, y.partial ? y.partial.pct.toFixed(0) + '%' : '둘러쌈'); }
// 10분 전 영상에서 발견하고 진행 방향을 확인한 경우
{ e.start({ ...o, teams: 90 }); const s2 = e.snapshot(), was = new Map(r.posts.filter(p => p.team !== null).map(p => [p.team, p])); let n = 0;
  const W = e.reach(75, c[2], c[3], 10).ways; ok('포착 지점의 도로 방향', W.length >= 1 && W.length <= 4, W.map(x => x.text).join(' / '));
  for (const v of W.slice(0, 2)) { e.restore(s2); const a = e.reach(75, c[2], c[3], 10); const x = e.sight(75, c[2], c[3], 10, v); if (x.fail) { ok('방향 확인 포착', false, x.why); continue; }
    ok(`  ${v.text}: 방향을 확인하면 좁힌다`, !x.same && !x.partial, x.same ? '유지됨' : ''); const B = blocks(x.posts), T0 = 65, ends = v.k === null ? [[e.nearest(c[2], c[3]), T0]] : [[e.to[v.k], T0 + w[v.k] / 1.1 * (1 - v.f)], [e.from[v.k], T0 + w[v.k] / 1.1 * v.f]], free = ends.some(([s, t]) => escapeTime(s, t, B) < Infinity);
    const side = p => { const y = p.lat - c[2], z = (p.lon - c[3]) * Math.cos(c[2] * Math.PI / 180); return Math.cos(Math.atan2(z, y) - v.head); }, far = L => L.length ? L.reduce((s, p) => s + Math.hypot(p.lat - c[2], (p.lon - c[3]) * .82) * 111, 0) / L.length : 0, back0 = r.posts.filter(p => side(p) < -.2), back1 = x.posts.filter(p => !p.extra && side(p) < -.2), front = [...was.values()].filter(p => side(p) > .2), stay = front.filter(p => x.posts.some(q => q.team === p.team && q.k === p.k)).length; const went = front.filter(p => x.posts.some(q => q.team === p.team && q.k !== p.k) || (x.small || []).some(q => q.team === p.team)).length, wait = front.filter(p => x.wait.some(q => q.team === p.team)).length;
    ok(`  ${v.text}: 표시와 실제 탈출 여부 일치`, free === (x.holes > 0), `구멍 ${x.holes}, 10분에 최대 ${a.km.toFixed(0)}km, ${x.same ? '유지' : x.half ? '반대쪽만 좁힘' : '전체 좁힘'}, 앞쪽 ${front.length}팀 중 이동 ${went} 유지 ${stay} 대기 ${wait}, 뒤쪽 거리 ${far(back0).toFixed(0)}→${far(back1).toFixed(0)}km, 군 이동 ${x.moved}`); ok('    앞쪽 팀은 거의 옮기지 않음', went <= Math.max(2, front.length * .25), `${went}/${front.length}`); } }
// 예상 위치와 가상 도주 차량
{ e.start({ ...o, teams: 90 }); const P = [20, 40, 60].map(t => e.predict(t)); ok('예상 위치 합계', P.every(x => x.top.length && Math.abs(x.dots.reduce((a, d) => a + d[2], 0) - 100) < 1e-6), P.map(x => `${x.t}분 ${x.top.map(q => Math.round(q.p)).join('/')}% ${Math.round(x.top[0].km)}km`).join(', '));
  const T0 = Date.now(); for (let i = 0; i < 5; i++) e.predict(30 + i); ok('예상 위치 계산 시간', (Date.now() - T0) / 5 < 400, `${Math.round((Date.now() - T0) / 5)}ms`);
  let good = 0, hit = 0, want = 0, n = 0, ends = []; for (let s = 1; s <= 60; s++) { const f = e.runaway(s); if (f.fail) continue; n++; let c = f.edges[0][1] === -o.gap; f.edges.forEach(([k, t], i) => { if (i && (e.from[k] !== e.to[f.edges[i - 1][0]] || t <= f.edges[i - 1][1])) c = false; }); if (c && f.pts.every((p, i) => !i || p[2] >= f.pts[i - 1][2] - 1e-9)) good++; ends.push(f.end);
    const x = P[0], at = f.pts.find(p => p[2] >= 20) || f.pts[f.pts.length - 1]; want += x.top[0].p; if (Math.hypot(at[1] - x.top[0].lat, (at[0] - x.top[0].lon) * .82) * 111 < 5) hit++; }
  ok('가상 도주 경로가 이어지고 시간이 앞으로 감', n > 50 && good === n, `${good}/${n}, 끝 ${Math.round(Math.min(...ends))}~${Math.round(Math.max(...ends))}분`); console.log(`  참고 20분 예상 1순위: 예측 ${Math.round(want / n)}%, 가상 차량이 실제 5km 안 ${Math.round(hit / n * 100)}%`); }
console.log(bad ? `실패 ${bad}건` : '모두 통과'); process.exit(bad ? 1 : 0);
