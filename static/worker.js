importScripts("engine.js");
let e, snaps = [];
onmessage = async ({ data: { id, cmd, a } }) => {
  let r;
  try {
    if (cmd === "init") { const [g, p, n] = await Promise.all(["/data/graph.json", "/data/places.json", "/data/narrow.json"].map(u => fetch(u).then(x => x.json()))); e = createEngine(g, p, n); r = { roads: e.roads() }; }
    else if (cmd === "traffic") r = { ...e.setTraffic(a), ...e.congestion() };
    else if (cmd === "start") { r = e.start(a); snaps = r.fail ? [] : [e.snapshot()]; }
    else if (cmd === "standby") { snaps = []; r = e.standby(a.o, a.sites, a.o.units); if (!r.fail) { r.was = e.trial(a.o, a.sites, a.o.units); r.now = e.trial(a.o, a.sites, r.units); if (r.was.fail || r.now.fail) r = r.was.fail ? r.was : r.now; } }
    else if (cmd === "trial") { snaps = []; r = e.trial(a.o, a.sites, a.o.units); }
    else if (cmd === "cams") { e.setCams(a); r = {}; }
    else if (cmd === "look") { e.restore(snaps[a.base]); r = { list: e.look(a.t) }; }
    else if (cmd === "exits") { e.restore(snaps[a.base]); r = { list: e.exits(a.t, a.out) }; }
    else if (cmd === "predict") { e.restore(snaps[a.base]); r = { list: a.at.map(t => e.predict(t, a.wall)) }; }
    else if (cmd === "runaway") { e.restore(snaps[0]); r = e.runaway(a.seed); }
    else if (cmd === "reach") { e.restore(snaps[a.base]); r = e.reach(a.t, a.lat, a.lon, a.lag, a.name); }
    else if (cmd === "place" || cmd === "fill" || cmd === "guard") { e.restore(snaps[a.base]); r = cmd === "place" ? e.place(a.t, a.list) : cmd === "guard" ? e.guard(a.t, a.list) : e.fill(a.t, a.list.open, a.list.out); if (!r.fail) { snaps.length = a.base + 1; snaps.push(e.snapshot()); } }
    else { e.restore(snaps[a.base]); if (a.fix) e.adjust(a.fix); r = cmd === "sight" ? e.sight(a.t, a.lat, a.lon, a.lag, a.way) : e.advance(a.t); if (!r.fail) { snaps.length = a.base + 1; snaps.push(e.snapshot()); } }
    if (r.teams) r.teams = r.teams.map(t => ({ ...t, legs: t.legs.slice() }));
  } catch (x) { r = { fail: true, why: "계산 오류: " + x.message }; }
  postMessage({ id, r });
};
