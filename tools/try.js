// 엔진 시험: node tools/try.js 위도 경도 확인공백(분) 팀수 [포착1 위도 경도 포착2 위도 경도]
const fs = require('fs'), mk = require('../static/engine.js'), J = f => JSON.parse(fs.readFileSync(__dirname + '/../data/' + f, 'utf8'));
let T = Date.now(); const lap = s => { console.log(s, ((Date.now() - T) / 1000).toFixed(1) + 's'); T = Date.now(); };
const e = mk(J('graph.json'), J('places.json')); e.setTraffic(J('traffic_sample.json').s);
const [la, lo, gap, teams, a1, o1, a2, o2] = process.argv.slice(2).map(Number);
const sm = r => { const p = r.posts; console.log('  need', r.need, 'ontime', p.filter(x => x.arrive !== null && x.arrive <= (x.due ?? 1e9)).length, 'late', p.filter(x => x.arrive > (x.due ?? 1e9)).length, 'gap', p.filter(x => x.arrive === null).length, 'cop', p.filter(x => x.cop).length, 'done', r.done.toFixed(0), 'cls', [0, 1, 2, 3, 4].map(c => p.filter(x => x.cls == c).length).join()); };
const r = e.start({ lat: la, lon: lo, gap, teams, prep: 15, pprep: 4, cops: 4, inner: 20, fug: 1.1, arm: .85 }); lap('start'); sm(r);
console.log('  hubs', r.hubs.length, 'ok', r.hubs.filter(h => h.ok).length, 'early', r.early.length, r.caught.toFixed(0) + '%');
const s0 = e.snapshot(), T1 = +process.argv[10] || 70, a = e.advance(T1); lap('advance'); if (a.fail) console.log(a.why); else { sm(a); console.log('  wait', a.wait.length, 'release', a.releaseAt.toFixed(0), 'strip', a.strip.toFixed(0), 'sweep', a.sweep.toFixed(0)); }
const S2 = [[a1 || la + .2, o1 || lo + .3], [a2 || la + .22, o2 || lo + .32]];
for (const [w, s] of [['바로 포착', s0], ['전진 뒤 포착', e.snapshot()]]) { e.restore(s); console.log('--', w);
  [T1 + 10, T1 + 40].forEach((t, i) => { const x = e.sight(t, ...S2[i]); lap('sight ' + t.toFixed(0)); if (x.fail) return console.log(x.why); sm(x);
    console.log('  H', x.radius, '구멍', x.holes, 'wait', x.wait.length, 'esc', x.escaped, 'army last', Math.max(...x.posts.map(q => q.arrive || 0)).toFixed(0)); }); }
