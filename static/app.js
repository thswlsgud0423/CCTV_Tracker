"use strict";
const $ = s => document.querySelector(s), C = { army: "#4c90f0", cop: "#13c9ba", run: "#fbb360", bad: "#ff4d4d", text: "#f6f7f9" };
// 시설은 모두 가상 위치다
const SITES = [["가상 시설 A (광주 서쪽)", 35.16, 126.79], ["가상 시설 B (여수)", 34.76, 127.66], ["가상 시설 C (순천)", 34.95, 127.49], ["가상 시설 D (목포)", 34.81, 126.42]];
let phases = [], now = 0, end = 200, playing = false, tab = "army", sel = null, picking = null, zero = 14 * 60, traffic = null, base = null, ready = false;

// ── 계산 일꾼
const worker = new Worker("worker.js"), jobs = new Map(); let jid = 0;
worker.onmessage = ({ data }) => { jobs.get(data.id)(data.r); jobs.delete(data.id); };
const ask = (cmd, a) => new Promise(ok => { jobs.set(++jid, ok); worker.postMessage({ id: jid, cmd, a }); });
const busy = m => { $("#busy").hidden = !m; if (m) $("#busy span").textContent = m; working = !!m; $("#play").disabled = working; for (const b of ["#cctv", "#step", "#copy"]) $(b).disabled = working || !phases.length; };

const hm = t => { const m = ((Math.floor(zero + t + 1e-6) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const hmUp = t => hm(Math.ceil(t - 1e-6)), esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const grid8 = p => mgrs.forward([p.lon, p.lat], 4).replace(/^(\d+\w)(\w\w)(\d{4})(\d{4})$/, "$1 $2 $3 $4");
const unitName = id => { const i = id.lastIndexOf("-"), a = id.slice(0, i); return `${a}${/^\d+$/.test(a) ? "부대" : ""} ${id.slice(i + 1)}팀`; };

// ── 실제 사용: 시계는 실제 시각을 따르고, 차단은 현장 보고가 들어와야 인정한다
let working = false, live = null, follow = true, tracks = [];   // live: {id, found, start, events, reports}. 이 컴퓨터의 data/saved 에 저장한다
let replay = null;                                   // 지난 훈련 다시 보기: {end, x}. 아무것도 저장하지 않는다
const clock = () => replay ? replay.end : (Date.now() - live.found) / 60000;
// 저장: 차례로 하나씩. 다른 기기(휴대폰 등)가 먼저 바꿨으면 덮어쓰지 않고 새로 읽게 한다
let revision = "0", saving = Promise.resolve();
const STALE = "다른 기기에서 상황이 바뀌어 저장하지 않았습니다. 새로고침한 뒤 다시 하세요.";
function save(name, x) { if (replay) return saving; const body = JSON.stringify(x); return saving = saving.then(async () => { const r = await fetch("/api/save/" + name, { method: "POST", body, headers: { "X-Rev": revision } }); if (r.status === 409) return say(STALE, true, 0); if (!r.ok) throw 0; if (name === "session") revision = (await r.json()).rev; }).catch(() => say("저장하지 못했습니다. 서버 창이 켜져 있는지 확인하세요.", true, 0)); }
setInterval(() => { saving = saving.then(async () => { const r = await fetch("/api/rev").then(q => q.json()).catch(() => null); if (r === null || r === revision || working || sim || replay) return; if (!live && r === "0") { revision = r; return; } if (track.on || edits.size || !$("#ask").hidden || !$("#setup").hidden) say("다른 기기에서 상황이 바뀌었습니다. 하던 일을 마치고 새로고침하세요.", true, 0); else location.reload(); }); }, 10000);
async function copyText(t) { try { await navigator.clipboard.writeText(t); } catch { const a = Object.assign(document.createElement("textarea"), { value: t }); document.body.append(a); a.select(); const ok = document.execCommand("copy"); a.remove(); if (!ok) throw 0; } }
const rkey = (who, k) => `${who}|${k}`, smallKey = s => `s${s.lat.toFixed(5)},${s.lon.toFixed(5)}`, NOREP = 5;
// 보고에 맞춘 도착 시각. 도착 보고가 없으면 예정 시각이 지나도 아직 오지 않은 것으로 본다
function eff(who, k, arrive, depart, t) {
  const x = live.reports[rkey(who, k)] || {}; if (x.out) return { out: true, arrive: null };
  if (x.arr !== undefined) return { arrive: x.arr, arr: true };
  let d = x.dep !== undefined && depart !== null ? x.dep - depart : depart !== null && t > depart ? t - depart : 0, a = arrive + d;
  const mute = a <= t; if (mute) a = t + NOREP; return { arrive: a, dep: x.dep !== undefined, nodep: depart !== null && x.dep === undefined && t > depart, mute, depart: x.dep ?? (depart !== null ? Math.max(depart, t > depart ? t : depart) : null) };
}
function view(p, t) {
  if (!live) return p;
  const post = q => { const v = { ...q, rep: null, crep: null, id: q.team === null ? null : p.teams[q.team].id };
    if (q.team !== null) { const e = eff(v.id, q.k, q.arrive, q.stay ? null : q.depart, t); v.rep = e; v.arrive = e.arrive; if (e.out) v.team = null; else if (!q.stay && !e.arr) v.depart = e.depart; }
    if (q.cop) { const e = eff(q.cop.id, q.k, q.cop.arrive, null, t); v.crep = { ...e, id: q.cop.id }; v.cop = e.out ? null : { ...q.cop, arrive: e.arrive }; } return v; };
  const posts = p.posts.map(post), small = p.small && p.small.map(s => { if (s.arrive == null) return s; const id = s.team !== undefined ? p.teams[s.team].id : s.who.slice(3), e = eff(id, smallKey(s), s.arrive, null, t); return { ...s, rep: { ...e, id }, arrive: e.arrive, ok: e.arrive !== null && e.arrive <= s.due }; });
  const v = { ...p, posts, small, wait: p.wait.map(post) }; v.leaky = !!p.prior || !!p.partial || posts.some(isOpen) || (small || []).some(s => !s.ok); v.inNeg = v.leaky ? p.neg : p.clip;
  const firstOf = q => Math.min(q.rep && q.rep.arr ? q.arrive : Infinity, q.crep && q.crep.arr ? q.cop.arrive : Infinity), shut = Math.max(...posts.filter(q => !q.extra).map(firstOf), ...(small || []).map(s => s.rep && s.rep.arr ? s.arrive : Infinity));
  v.closeAt = v.leaky ? Infinity : shut; v.releaseAt = p.kind === "start" ? 0 : shut === Infinity ? Infinity : Math.max(p.releaseAt, shut + (p.sweep || 0)); return v;
}
const hubsAt = t => !live ? base.hubs : base.hubs.map(h => { if (h.team === null) return h; const e = eff(h.team, "h" + h.name, h.arrive, null, t); return { ...h, rep: { ...e, id: h.team }, arrive: e.arrive, ok: e.arrive !== null && e.arrive <= h.due }; });
const earlyAt = t => !live ? base.early : base.early.map(q => { const e = eff(q.team, q.k, q.arrive, null, t); return { ...q, rep: { ...e, id: q.team }, arrive: e.arrive }; });
// 다음 계산에 넘길 현장 상황
function fixes(p, t) {
  const v = view(p, t), x = { team: {}, cop: {}, out: [], copOut: [], releaseAt: Math.min(v.releaseAt, 1e9) }, cop = e => { if (!e) return; if (e.out) x.copOut.push(e.id); else x.cop[e.id] = e.arrive; };
  hubsAt(t).forEach(h => cop(h.rep)); earlyAt(t).forEach(q => cop(q.rep));
  const team = (i, was, e) => { if (e.out) x.out.push(i); else if (Math.abs(e.arrive - was) > .01) x.team[i] = e.arrive - was; };
  p.wait.forEach((q, i) => { if (q.team !== null) team(q.team, q.arrive, v.wait[i].rep); cop(v.wait[i].crep); });
  p.posts.forEach((q, i) => { if (q.team !== null) team(q.team, q.arrive, v.posts[i].rep); cop(v.posts[i].crep); });
  (p.small || []).forEach((s, i) => { const e = v.small[i].rep; if (!e) return; if (s.team !== undefined) team(s.team, s.arrive, e); else cop(e); });
  for (const k in live.reports) if (live.reports[k].out) { const id = k.slice(0, k.lastIndexOf("|")), i = p.teams.findIndex(q => q.id === id); if (i >= 0) { if (!x.out.includes(i)) x.out.push(i); } else if (!x.copOut.includes(id)) x.copOut.push(id); }
  return x;
}
const act3 = (e, k) => { if (!live || !e || !follow) return ""; const b = (c, n) => `<button data-r="${c}" data-w="${esc(e.id)}" data-p="${esc(k)}">${n}</button>`; return `<div class="rep">${e.arr || e.out ? b("undo", "보고 취소") : (e.dep || e.stay || e.police ? "" : b("dep", "출발")) + b("arr", "차단 완료") + b("out", "불가")}</div>`; };
function report(c, w, k) { if (replay) return; const key = rkey(w, k), t = Math.round(clock() * 100) / 100; if (c === "undo") delete live.reports[key]; else live.reports[key] = { ...live.reports[key], [c]: c === "out" ? true : t }; live.log.push([t, c, key]); save("session", live); draw(true); }
const phaseAt = t => { let r = phases[0]; for (const p of phases) if (p.t <= t) r = p; return r; };

// 길목 상태. kind: bad(실패) army(군이 막음) cop(경찰이 막음) wait(진행 중)
function status(p, t) {
  const cop = p.cop && p.cop.arrive <= t, late = p.due !== null && p.arrive !== null && p.arrive > p.due + .01, m = late ? Math.ceil(p.arrive - p.due) : 0;
  if (p.team === null && p.extra) return { kind: cop ? "cop" : "wait", text: !p.cop ? "팀 없음" : cop ? "경찰 차단" : "경찰 이동 중", held: cop, sub: "안쪽 추가 차단" };
  if (p.team === null) return p.cop ? { kind: "bad", text: cop ? "군 없음 · 경찰만" : "군 없음", held: cop, sub: cop ? "" : `경찰 ${hmUp(p.cop.arrive)} 선점` } : { kind: "bad", text: "빈틈", held: false, open: true };
  if (p.arrive <= t) return { kind: late ? "bad" : "army", text: late ? `차단 · ${m}분 늦음` : "차단", held: true, army: true };
  const open = p.arrive > (p.enemy ?? 1e9) && !p.cop;
  if (live && p.rep && p.rep.nodep) return { kind: "bad", text: "출발 보고 없음", held: cop, open, sub: cop ? "경찰이 막는 중" : "무전 확인 필요" };
  if (live && p.rep && p.rep.mute) return { kind: "bad", text: "도착 보고 없음", held: cop, open, sub: cop ? "경찰이 막는 중" : "무전 확인 필요" };
  if (late) return { kind: "bad", text: open ? `뚫림 · ${m}분 늦음` : `${m}분 늦음`, held: cop, open, sub: p.cop ? `경찰 ${hmUp(p.cop.arrive)} 선점` : "" };
  const left = live && p.rep ? p.rep.dep || p.stay : p.depart <= t, going = left ? "이동 중" : p.hold ? "전체 차단 뒤 출발" : "출발 전";
  if (cop) return { kind: "cop", text: "경찰 선점", held: true, sub: "군 " + going };
  return { kind: "wait", text: going, held: false, open };
}
// 팀 위치만 고친 단계: 구역은 앞 단계 것을 그대로 쓰고 도착에 따라 바뀌는 것만 다시 본다
const rootOf = p => p.root || p, before = p => phases[phases.indexOf(rootOf(p)) - 1] || null;
const isOpen = p => !p.extra && (Math.min(p.arrive ?? Infinity, p.cop ? p.cop.arrive : Infinity) > (p.enemy ?? Infinity) || (p.team === null && !p.cop));

// ── 지도
const map = new maplibregl.Map({
  container: "map", center: [127.0, 35.4], zoom: 7.6, pitch: 0, maxPitch: 70, attributionControl: { compact: true }, localIdeographFontFamily: '"Malgun Gothic",sans-serif',
  maxBounds: [[123.6, 32.6], [131.4, 38.6]],
  style: { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      sat: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 18, attribution: "위성사진 Esri, Maxar, Earthstar Geographics" },
      dem: { type: "raster-dem", tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 12, encoding: "terrarium" },
      osm: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: "도로 © OpenStreetMap" } },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#0b0e12" } },
      { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -.25, "raster-brightness-max": .88, "raster-contrast": .12 } },
      { id: "shade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": .35, "hillshade-shadow-color": "#000", "hillshade-highlight-color": "#8a93a0", "hillshade-accent-color": "#000" } },
      { id: "road2", type: "line", source: "osm", "source-layer": "transportation", minzoom: 9.5, filter: ["in", ["get", "class"], ["literal", ["primary", "secondary", "tertiary"]]], paint: { "line-color": "#fff", "line-opacity": .28, "line-width": ["interpolate", ["linear"], ["zoom"], 9, .4, 14, 2] } },
      { id: "road1", type: "line", source: "osm", "source-layer": "transportation", filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]], paint: { "line-color": "#fff", "line-opacity": .5, "line-width": ["interpolate", ["linear"], ["zoom"], 7, .6, 14, 3] } } ] } });
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-left");
const mapReady = new Promise(ok => map.on("load", ok));
let offline = false; map.on("error", e => { if (e.sourceId === "sat" && !offline && map.getLayer("ownroads")) { offline = true; map.setLayoutProperty("ownroads", "visibility", "visible"); } });

const FC = f => ({ type: "FeatureCollection", features: f }), F = (geometry, properties = {}) => ({ type: "Feature", geometry, properties }), PT = (lon, lat, p) => F({ type: "Point", coordinates: [lon, lat] }, p);
function icon(name, draw, size = 26) { const c = document.createElement("canvas"), r = 2; c.width = c.height = size * r; const x = c.getContext("2d"); x.scale(r, r); draw(x, size); map.addImage(name, x.getImageData(0, 0, size * r, size * r), { pixelRatio: r }); }
function addLayers(roads) {
  // 군대부호를 따른 표식: 아군은 파란 직사각형, 적은 빨간 마름모
  icon("team", x => { x.fillStyle = "#1f4b99"; x.strokeStyle = "#cfe1ff"; x.lineWidth = 1.4; x.fillRect(4, 8, 18, 11); x.strokeRect(4, 8, 18, 11); x.beginPath(); x.moveTo(4, 8); x.lineTo(22, 19); x.moveTo(22, 8); x.lineTo(4, 19); x.stroke(); });
  icon("base", x => { x.fillStyle = "rgba(17,20,24,.85)"; x.strokeStyle = C.army; x.lineWidth = 1.6; x.fillRect(5, 5, 14, 9); x.strokeRect(5, 5, 14, 9); x.beginPath(); x.moveTo(5, 5); x.lineTo(5, 22); x.stroke(); });
  icon("foe", x => { x.fillStyle = "rgba(200,30,30,.9)"; x.strokeStyle = "#fff"; x.lineWidth = 1.8; x.beginPath(); x.moveTo(15, 3); x.lineTo(27, 15); x.lineTo(15, 27); x.lineTo(3, 15); x.closePath(); x.fill(); x.stroke(); }, 30);
  const block = (n, col, fill) => icon(n, x => { x.fillStyle = fill ? col : "rgba(17,20,24,.85)"; x.strokeStyle = fill ? "#fff" : col; x.lineWidth = 1.8; x.fillRect(6, 6, 12, 12); x.strokeRect(6, 6, 12, 12); }, 24);
  block("p-army", C.army, true); block("p-cop", C.cop, true); block("p-wait", C.text, false); block("p-old", "#8f99a8", false);
  icon("p-bad", x => { x.fillStyle = "#c21f1f"; x.strokeStyle = "#fff"; x.lineWidth = 1.8; x.fillRect(5, 5, 16, 16); x.strokeRect(5, 5, 16, 16); x.beginPath(); x.moveTo(9, 9); x.lineTo(17, 17); x.moveTo(17, 9); x.lineTo(9, 17); x.stroke(); });
  icon("h-ok", x => { x.fillStyle = C.cop; x.beginPath(); x.arc(9, 9, 4.5, 0, 7); x.fill(); }, 18); icon("h-wait", x => { x.strokeStyle = C.text; x.lineWidth = 1.6; x.beginPath(); x.arc(9, 9, 4, 0, 7); x.stroke(); }, 18); icon("h-bad", x => { x.fillStyle = "#c21f1f"; x.strokeStyle = "#fff"; x.lineWidth = 1.4; x.beginPath(); x.arc(9, 9, 5.5, 0, 7); x.fill(); x.stroke(); }, 18);
  map.setTerrain({ source: "dem", exaggeration: 1.3 });
  for (const s of ["jam", "slow", "likely", "likelyno", "small", "smallpt", "guess", "trail", "fugitive", "mask", "reach", "ranges", "ring", "paths", "posts", "teams", "hubs", "bases", "foe", "cams", "pins", "outs"]) map.addSource(s, { type: "geojson", data: FC([]) });
  map.addSource("own", { type: "geojson", data: F(roads) });
  const L = (id, source, type, paint, layout = {}, more = {}) => map.addLayer({ id, source, type, paint, layout, ...more }), txt = { "text-font": ["Noto Sans Regular"], "text-size": 12 }, halo = { "text-color": C.text, "text-halo-color": "#0b0e12", "text-halo-width": 1.4 };
  L("ownroads", "own", "line", { "line-color": "#aab4c2", "line-opacity": .45, "line-width": .8 }, { visibility: "none" });
  L("slow", "slow", "line", { "line-color": "#ffd0ea", "line-width": 1.6, "line-opacity": .75 }); L("jam", "jam", "line", { "line-color": "#ff4fb0", "line-width": 2.6 });
  L("mask", "mask", "fill", { "fill-color": "#05070a", "fill-opacity": .42 });
  L("reach", "reach", "fill", { "fill-color": C.run, "fill-opacity": .2 }); L("reachline", "reach", "line", { "line-color": C.run, "line-width": 1.6 });
  L("ranges", "ranges", "line", { "line-color": C.run, "line-opacity": .95, "line-width": 1.5 });
  L("ringglow", "ring", "line", { "line-color": ["get", "c"], "line-width": 9, "line-opacity": .22, "line-blur": 5 }); L("ring", "ring", "line", { "line-color": ["get", "c"], "line-width": 2.2 }, {}, { filter: ["get", "shut"] });
  L("ringopen", "ring", "line", { "line-color": ["get", "c"], "line-width": 2, "line-dasharray": [2.5, 2] }, {}, { filter: ["!", ["get", "shut"]] });
  L("likely", "likely", "line", { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["get", "p"], 0, 2.5, 50, 8], "line-opacity": .85 }, { "line-cap": "round", "line-join": "round" });
  L("small", "small", "line", { "line-color": ["case", ["get", "ok"], C.cop, C.bad], "line-width": 2.5 }, {}, { minzoom: 9 });
  L("smallpt", "smallpt", "circle", { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2, 12, 5], "circle-color": ["case", ["get", "ok"], ["case", ["get", "on"], C.cop, "#0b0e12"], "#c21f1f"], "circle-stroke-color": ["case", ["get", "ok"], C.cop, "#fff"], "circle-stroke-width": 1.4 });
  L("guess", "guess", "circle", { "circle-color": "#ff9d3c", "circle-opacity": .5, "circle-blur": .5, "circle-radius": ["interpolate", ["linear"], ["get", "p"], 0, 0, .1, 3, 5, 10, 30, 22] });
  L("trail", "trail", "line", { "line-color": "#ff4d4d", "line-width": 2.5, "line-dasharray": [1.5, 1.2] });
  L("paths", "paths", "line", { "line-color": ["get", "c"], "line-width": ["case", ["get", "sel"], 3.5, 1.5], "line-opacity": ["case", ["get", "sel"], 1, .75] });
  map.addLayer({ id: "names", type: "symbol", source: "osm", "source-layer": "place", filter: ["in", ["get", "class"], ["literal", ["city", "town"]]], layout: { ...txt, "text-field": ["coalesce", ["get", "name:ko"], ["get", "name"]], "text-size": ["match", ["get", "class"], "city", 14, 12] }, paint: { ...halo, "text-color": "#d3d8de" } });
  L("outs", "outs", "circle", { "circle-radius": 7, "circle-color": C.run, "circle-stroke-color": "#0b0e12", "circle-stroke-width": 2 }); L("outsno", "outs", "symbol", halo, { ...txt, "text-field": ["get", "n"], "text-size": 13, "text-offset": [0, 1], "text-anchor": "top" });
  L("bases", "bases", "symbol", halo, { ...txt, "icon-image": "base", "icon-allow-overlap": true, "icon-size": ["case", ["has", "n"], 1.3, .85], "text-field": ["coalesce", ["get", "n"], ""], "text-offset": [0, 1], "text-anchor": "top", "text-optional": true });
  icon("cam", x => { x.fillStyle = "#0b0e12"; x.strokeStyle = "#f6f7f9"; x.lineWidth = 1.4; x.fillRect(3, 6, 10, 8); x.strokeRect(3, 6, 10, 8); x.beginPath(); x.moveTo(13, 9); x.lineTo(18, 6); x.lineTo(18, 14); x.lineTo(13, 11); x.closePath(); x.fillStyle = "#f6f7f9"; x.fill(); }, 21);
  L("cams", "cams", "symbol", {}, { "icon-image": "cam", "icon-allow-overlap": false, "icon-size": ["interpolate", ["linear"], ["zoom"], 9, .7, 12, 1] }, { minzoom: 9 });
  map.on("click", "cams", e => { if (!picking) { const c = cams[e.features[0].properties.i]; hidden.delete(`${c[0]}${c[1]}`); openCam(c, true); } }); map.on("moveend", placeCams); map.on("terrain", placeCams); map.on("sourcedata", e => { if (e.sourceId === "cams" && e.isSourceLoaded) placeCams(); });
  L("hubs", "hubs", "symbol", {}, { "icon-image": ["get", "i"], "icon-allow-overlap": true });
  L("hubnames", "hubs", "symbol", halo, { ...txt, "text-field": ["get", "n"], "text-size": 11, "text-offset": [0, .9], "text-anchor": "top" }, { minzoom: 10 });
  L("posts", "posts", "symbol", {}, { "icon-image": ["get", "i"], "icon-allow-overlap": true, "icon-ignore-placement": true, "symbol-sort-key": ["get", "o"], "icon-size": ["interpolate", ["linear"], ["zoom"], 7, ["case", ["get", "sel"], 1.3, .8], 10, ["case", ["get", "sel"], 1.5, 1]] });
  L("postnames", "posts", "symbol", halo, { ...txt, "text-field": ["get", "n"], "text-size": 11.5, "text-offset": [0, 1.1], "text-anchor": "top" }, { minzoom: 9 });
  L("teams", "teams", "symbol", {}, { "icon-image": "team", "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 7, .62, 10, .95] });
  L("likelyno", "likelyno", "symbol", { "text-color": "#0b0e12", "text-halo-color": "#fff", "text-halo-width": 7 }, { ...txt, "text-font": ["Noto Sans Bold"], "text-field": ["get", "n"], "text-size": 14, "text-offset": [0, -1.6], "text-allow-overlap": true, "icon-allow-overlap": true });
  L("reachtext", "reach", "symbol", { ...halo, "text-color": "#ffd9a0" }, { ...txt, "symbol-placement": "line", "text-field": ["get", "n"], "symbol-spacing": 260, "text-size": 13, "text-offset": [0, -.9] });
  L("rangetext", "ranges", "symbol", { ...halo, "text-color": "#ffd9a0" }, { ...txt, "symbol-placement": "line", "text-field": ["get", "n"], "symbol-spacing": 300, "text-size": 12 });
  L("guesstext", "guess", "symbol", { ...halo, "text-color": "#ffb866" }, { ...txt, "text-field": ["get", "n"], "text-size": 14, "text-offset": [0, -1.2], "text-allow-overlap": true });
  L("fugitive", "fugitive", "circle", { "circle-color": "#ff2d2d", "circle-radius": 8, "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 });
  L("fugname", "fugitive", "symbol", halo, { ...txt, "text-field": ["get", "n"], "text-size": 13, "text-offset": [0, 1.1], "text-anchor": "top", "text-allow-overlap": true });
  L("foe", "foe", "symbol", { ...halo }, { ...txt, "icon-image": "foe", "icon-allow-overlap": true, "text-allow-overlap": true, "text-field": ["get", "n"], "text-size": 13, "text-offset": [0, 1.4], "text-anchor": "top" });
  L("pins", "pins", "symbol", { ...halo, "text-color": ["case", ["get", "e"], C.run, C.text] }, { ...txt, "icon-image": "team", "icon-size": ["case", ["get", "e"], 1.35, 1.05], "icon-allow-overlap": true, "icon-ignore-placement": true, "text-field": ["get", "n"], "text-size": 12, "text-offset": [0, 1], "text-anchor": "top", "text-optional": true }); dragPins();
  map.on("click", "posts", e => { if (!picking) { sel = +e.features[0].properties.k; draw(true); show(); } });
  for (const l of ["posts", "hubs", "cams", "pins", "teams", "bases"]) { map.on("mouseenter", l, () => { if (!picking) map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", l, () => { if (!picking) map.getCanvas().style.cursor = ""; }); }
  map.on("click", "hubs", e => { if (picking) return; const p = e.features[0].properties; new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(`<b>${esc(p.n)}</b><br>${esc(p.d)}`).addTo(map); });
}

// ── 등시간선·포위망 테두리
function contour(values, level) {                    // values 가 level 이상인 곳의 다각형
  const m = base.gridMeta, c = d3.contours().size([m.GX, m.GY]).smooth(true).contour(values, level);
  return { type: "MultiPolygon", coordinates: c.coordinates.map(p => p.map(r => r.map(([x, y]) => [m.X0 + (x - .5) * m.SX, m.Y0 + (y - .5) * m.SY]))) };
}
const outline = g => ({ type: "MultiLineString", coordinates: g.coordinates.flat() });
const big = g => ({ type: "MultiLineString", coordinates: g.coordinates.map(p => p[0]).filter(r => r.length > 30).sort((a, b) => b.length - a.length).slice(0, 1) });   // 자잘한 조각을 뺀 바깥 테두리
function prepare(p) {
  p.neg = Float32Array.from(p.grid, x => -x); p.ring = contour(p.area, 0); p.box = new maplibregl.LngLatBounds(); p.ring.coordinates.forEach(q => q[0].length > 24 && q[0].forEach(x => p.box.extend(x)));
  p.mask = { type: "Polygon", coordinates: [[[120, 30], [135, 30], [135, 41], [120, 41], [120, 30]], ...p.ring.coordinates.filter(q => q[0].length > 24).map(q => q[0].slice().reverse())] };
  // 못 막은 길목이 없으면 도주자는 테두리 안에만 있을 수 있다
  p.clip = p.neg.map((x, i) => p.area[i] >= 0 ? x : -999); closing(p);
}
function closing(p) {
  p.leaky = !!p.prior || !!p.partial || p.posts.some(isOpen) || (p.small || []).some(s => !s.ok); p.inNeg = p.leaky ? p.neg : p.clip;
  p.closeAt = p.leaky ? Infinity : Math.max(...p.posts.filter(q => !q.extra).map(q => Math.min(q.arrive ?? Infinity, q.cop ? q.cop.arrive : Infinity)), ...(p.small || []).map(s => s.arrive ?? Infinity));
}
function teamPos(team, t, until) {                   // t 시각의 위치. 아직 나오지 않은 명령(until 이후)은 무시한다
  let g = null; for (const l of team.legs) if (l.order <= until && l.at[0] <= t) g = l; if (!g) return null;
  const a = g.at; if (t >= a[a.length - 1]) return { xy: g.xy[g.xy.length - 1], moving: false };
  let lo = 0, hi = a.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m; else hi = m; }
  const f = (t - a[lo]) / Math.max(1e-9, a[hi] - a[lo]), p = g.xy[lo], q = g.xy[hi], xy = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; return { xy, moving: true, rest: [xy, ...g.xy.slice(hi)] };
}

// 팀의 지금 위치. 출발·도착 보고가 늦으면 그만큼 늦춰 본다
function whereNow(p, p0, i, t) { const post = live && p.posts.find(q => q.team === i), plan = post && p0.posts.find(q => q.k === post.k); return { post, w: teamPos(p.teams[i], post ? t - (post.arrive - plan.arrive) : t, p.t) }; }
let tableKey = "", mapKey = "";
function draw(force) {
  if (!phases.length) return; if (replay && live) live.reports = reportsAt(now); const p0 = phaseAt(now), t = now, p = view(p0, t), idx = phases.indexOf(p0), hubs = hubsAt(t), set = (s, d) => map.getSource(s).setData(d);
  $("#clock b").textContent = hm(t); $("#clock span").textContent = `발견 ${t < 1 ? "시각" : `후 ${Math.floor(t)}분`}`; $("#time").value = t;
  document.querySelectorAll("#marks span").forEach(s => s.classList.toggle("on", +s.dataset.t <= t + .05));
  const was = before(p0), prev = was ? view(was, t) : null, both = prev && p.releaseAt > t;     // 기존 길목을 아직 풀지 않은 동안
  // 포착 없이 전진할 때는 사이 구역 수색이 끝나야 도주자 범위가 줄어든다
  const zone = both && p.kind === "advance" ? prev : p; set("reach", preview ? preview.reach : F(contour(zone.inNeg, -Math.max(t, zone.t + .5)), { n: zone.kind === "sight" ? `포착 뒤 ${Math.max(1, Math.round(t - zone.seen))}분 동안 갈 수 있는 곳` : "" }));
  const teams = [], paths = [];
  p.teams.forEach((x, i) => { const { w, post } = whereNow(p, p0, i, t); if (!w) return; if (!w.moving && !p.posts.some(q => q.team === i) && !(p.small || []).some(q => q.team === i) && !p.wait.some(q => q.team === i)) teams.push(PT(...w.xy, { tm: i })); if (w.moving && !(live && post && post.rep && !post.stay && !post.rep.dep)) { teams.push(PT(...w.xy, { tm: i })); const q = p.posts.find(q => q.team === i); paths.push(F({ type: "LineString", coordinates: w.rest }, { c: q && status(q, t).kind === "bad" ? C.bad : "#8abbff", sel: !!q && q.k === sel })); } });
  askExits(); set("outs", FC(tab === "cctv" ? outs.filter(x => outAll || x.top).map(x => PT(x.lon, x.lat, { n: hm(x.from) })) : []));
  set("teams", FC(tab === "place" ? [] : teams)); set("paths", FC(paths)); pins(p, p0, t);
  drawSim(); forecast(p, p0);
  const st = p.posts.map(q => [q, status(q, t)]), shut = p.closeAt <= t, oldOn = p.releaseAt > t ? p.wait : [], key = [idx, live && Math.floor(t), follow, sel, tab, oldOn.length, shut, t < 60, ...st.map(([, s]) => s.text + (s.sub || "")), (p.small || []).filter(s => s.ok && s.arrive <= t).length, ...hubs.map(h => h.arrive <= t)].join();
  if (key !== mapKey || force) { mapKey = key;
    set("posts", FC([...oldOn.map(q => PT(q.lon, q.lat, { i: "p-old", o: 0, n: "", k: q.k, sel: false })), ...st.map(([q, s]) => PT(q.lon, q.lat, { i: "p-" + (s.kind === "wait" ? "wait" : s.kind), o: s.kind === "bad" ? 9 : 1, n: q.town, k: q.k, sel: q.k === sel, tm: s.army ? q.team : -1 }))]));
    set("ring", FC([...(both ? [F(outline(prev.ring), { c: "#8f99a8", shut: true })] : []), F(outline(p.ring), { c: p.leaky ? C.bad : C.army, shut })])); set("mask", F(both ? prev.mask : p.mask));
    set("ranges", p.kind === "start" && t < 60 ? FC([10, 30, 60].map(m => F(big(contour(p.neg, -m)), { n: `${m}분` }))) : FC([]));
    const sm = both && p.kind === "advance" ? [...(p.smallOld || []), ...(p.small || [])] : p.small || [];
    set("small", FC(sm.map(s => F({ type: "MultiLineString", coordinates: s.lines }, { ok: s.ok })))); set("smallpt", FC(sm.map(s => PT(s.lon, s.lat, { ok: s.ok, on: s.arrive <= t }))));
    const at = new Map(p.posts.map(q => [q.k, q])); set("likely", FC(p.likely.top.map(x => F({ type: "LineString", coordinates: x.line }, { p: x.p })))); set("likelyno", FC(p.likely.top.map((x, i) => PT(at.get(x.k).lon, at.get(x.k).lat, { n: String(i + 1) }))));
    set("hubs", FC(hubs.map(h => PT(h.lon, h.lat, { i: h.ok ? (h.arrive <= t ? "h-ok" : "h-wait") : "h-bad", n: hubName(h), d: hubText(h) }))));
    const s = [...phases].reverse().find(q => q.site && q.t <= t); set("foe", preview ? preview.foe : FC([PT(s.site.lon, s.site.lat, { n: s === phases[0] ? "마지막 확인 위치" : `CCTV 포착 ${hm(s.seen ?? s.t)}` })]));
    set("guess", FC(fore && !(sim && sim.over) ? [...fore[0].dots.map(d => PT(d[0], d[1], { p: d[2], n: "" })), ...fore[0].top.slice(0, 1).map(q => PT(q.lon, q.lat, { p: 0, n: `예상 ${Math.round(q.p)}%` }))] : []));
    verdict(p, st, shut); table(p, st, oldOn);
  }
}
const hubName = h => h.kind === "역" ? `${h.name}역` : h.kind === "터미널" ? `${h.name} 터미널` : h.name;
const hubText = h => h.team === null || h.arrive === null ? "막을 경찰 없음" : h.ok ? `경찰 ${hmUp(h.arrive)} 차단 (탑승 가능 ${hm(h.due)})` : `늦음: ${hm(h.due)}부터 탑승 가능, 경찰 ${hmUp(h.arrive)} 도착`;

function verdict(p, st, shut) {
  const late = st.filter(([q]) => q.team !== null && !q.extra && q.due !== null && q.arrive > q.due + .01).length, none = st.filter(([q]) => q.team === null && !q.extra).length, open = p.posts.filter(isOpen).length, sm = p.small || [], smNo = sm.filter(s => !s.ok).length, n = (v, l, bad) => `<div class="${bad ? "bad" : ""}"><b>${v}</b>${l}</div>`;
  const copsOnly = p.posts.filter(q => q.team === null && q.cop).length, held = st.filter(([q, s]) => s.held && !q.extra).length;
  let line, sub = "", bad = false;
  const share = L => L.filter(q => !isOpen(q)).reduce((a, q) => a + q.share, 0), pct = p.partial ? Math.min(99, Math.round(p.partial.pct * share(p.posts) / Math.max(.01, share(phaseAt(now).posts)))) : 0;
  if (p.partial) { bad = pct < 50; line = pct >= 1 ? `유력 경로의 ${pct}%를 도주자보다 먼저 막습니다` : "지금 팀으로는 도주자를 앞지를 수 있는 길목이 없습니다"; sub = `완전 포위는 아닙니다. 모두 둘러싸려면 ${p.partial.need ? `약 ${p.partial.need}팀이` : "더 많은 팀이"} 필요하고 지금은 ${p.teams.length}팀입니다. ${pct < 1 && p.kind === "start" ? "유력한 길목 쪽으로 미리 보내 두고, CCTV로 위치를 찍으면 앞질러 막을 곳을 다시 정합니다." : "CCTV로 새 위치를 찍으면 막을 곳을 다시 정합니다."}`; }
  else if (open) { bad = true; line = `포위 실패: ${open}곳에서 도주자가 먼저 빠져나갈 수 있습니다`; sub = none > copsOnly ? `완전 포위하려면 군 ${none}팀이 더 필요합니다.` : "팀이 늦는 길목입니다. 준비시간을 줄이거나 가까운 부대에 팀을 늘려야 합니다."; }
  else if (smNo) { bad = true; line = `포위 실패: 큰길은 막지만 좁은 길 ${smNo}곳이 뚫립니다`; sub = `좁은 길 ${sm.length}곳 가운데 ${smNo}곳은 경찰도 군도 도주자보다 늦습니다. 경찰차를 늘리거나 미리 나눠 배치해야 합니다.`; }
  else if (p.prior) { bad = true; line = "포위 불확실: 앞 단계에서 뚫린 길로 이미 빠져나갔을 수 있습니다"; sub = "CCTV로 위치를 다시 확인해야 합니다. 지금 길목은 도주자가 안에 남아 있을 때만 유효합니다."; }
  else if (late || none) { bad = true; line = [late && `군 ${late}팀이 시한을 넘깁니다`, none && `군 ${none}팀이 모자랍니다`].filter(Boolean).join(", "); sub = "늦거나 빈 길목은 경찰이 먼저 막습니다."; }
  else line = shut ? (p.small ? "큰길과 좁은 길을 모두 막았습니다" : "큰길 길목을 모두 막았습니다") : p.small ? "큰길과 좁은 길을 모두 시한 안에 막을 수 있습니다" : "큰길 길목을 모두 시한 안에 막을 수 있습니다";
  if (!bad || !open) sub += ` 지금 군과 경찰이 ${p.need}곳 중 ${held}곳을 막고 있습니다.`;
  sub += p.small ? (smNo ? "" : ` 좁은 길 ${sm.length}곳 포함.`) : p.kind === "start" ? "" : p.km <= 15 ? " 이 구역은 골목길 자료가 없어 좁은 길을 확인하지 못했습니다." : ""; if (!p.small && !p.partial && !(p.km <= 15)) sub += " 큰길 기준이며, 좁은 길은 위치가 반경 15km 안으로 좁혀지면 막습니다.";
  if (p.moved !== undefined) sub = `${p.half ? "진행 방향 쪽은 그대로 두고 반대쪽을 좁힙니다. " : ""}${movedText(p)} ` + sub;
  if (p.wait.length && p.releaseAt > now) sub += p.releaseAt === Infinity ? ` 기존 길목 ${p.wait.length}곳은 새 길목이 모두 차단 보고될 때까지 풀지 마세요.` : ` 기존 길목 ${p.wait.length}곳은 ${hmUp(p.releaseAt)}까지 유지합니다.`;
  if (p.kind === "sight") sub = `${p.heading ? `${p.heading}쪽으로 이동 중. ` : "진행 방향 모름. "}${p.meet && !p.posts.some(q => q.k === p.meet.k && isOpen(q)) ? `앞길에서 가장 먼저 만날 곳은 ${p.meet.town} ${p.meet.road} (${Math.round(p.meet.pct)}%), 도주자가 빠르면 ${hm(p.meet.t)}에 닿습니다. ` : ""}` + sub;
  const mute = live ? st.filter(([q]) => q.rep && (q.rep.mute || q.rep.nodep)).length : 0; if (mute) sub = `군 ${mute}팀의 출발·도착 보고가 없어 막지 못한 것으로 계산합니다. 무전으로 확인하세요. ` + sub;
  $("#verdict").innerHTML = `<div class="nums">${p.partial ? n(p.need, "막을 길목") + n(pct + "%", "유력 경로 차단", bad) : n(p.need, "큰길 필요 팀")}${n(p.teams.length, "가용 팀", p.teams.length < p.need)}${n(late, "늦는 팀", late)}${p.partial ? "" : n(none, "군 빈틈", none)}${p.small ? n(smNo ? `${smNo}/${sm.length}` : sm.length, smNo ? "못 막는 좁은 길" : "좁은 길", smNo) : ""}</div><p class="${bad ? "bad" : ""}">${line}</p><small>${sub}</small>`;
}
function table(p, st, oldOn) {
  if (document.activeElement && document.activeElement.classList.contains("eta")) return;   // 적는 동안에는 표를 다시 그리지 않는다
  const top = $("#table").scrollTop; let h = "";
  if (tab === "place") { if (document.activeElement && document.activeElement.id === "paste") return; h = placeTable(p, phaseAt(now)); }
  else if (tab === "cctv") h = camTable();
  else if (tab === "small") {
    const L = p.small; h = !L ? `<p class="note">${!(p.km <= 15) ? "지금은 큰길만 막습니다. CCTV 포착으로 위치가 반경 15km 안으로 좁혀지면 그 구역의 골목길과 농로를 여기에 표시합니다." : "이 구역은 골목길 자료가 없습니다."}</p>` : `<p class="note">큰길 포위망을 비켜 갈 수 있는 길입니다. 경찰이 먼저 맡고, 경찰이 늦는 곳은 남는 군 팀이 갑니다.</p><table><thead><tr><th>막을 곳</th><th>팀</th><th>시한</th><th>도착</th><th>상태</th></tr></thead><tbody>` + L.map((s, i) => `<tr data-k="s${i}"><td>${esc(s.town)} ${s.road}${s.ways > 1 ? ` ${s.ways}갈래` : ""}<small>${grid8(s)}</small></td><td class="t">${s.team !== undefined ? unitName(p.teams[s.team].id) : s.who ? esc(s.who) : "없음"}</td><td class="due">${hm(s.due)}</td><td class="t">${s.arrive == null ? "" : hmUp(s.arrive)}</td><td class="s ${s.ok ? (s.arrive <= now ? "cop" : "wait") : "bad"}">${s.ok ? (s.arrive <= now ? "차단" : "이동 중") : s.arrive == null ? "빈틈" : s.arrive <= now ? "차단 · 늦음" : "늦음"}${act3(s.rep && { ...s.rep, police: true }, smallKey(s))}</td></tr>`).join("") + "</tbody></table>";
  } else if (tab === "army") {
    const rank = s => s.open ? 0 : s.kind === "bad" ? 1 : 2, rows = [...st].sort(([a], [b]) => rank(status(a, p.t)) - rank(status(b, p.t)) || (a.stay ? 1 : 0) - (b.stay ? 1 : 0) || b.share - a.share);
    const by = new Map(st.map(([q, s]) => [q.k, [q, s]])), first = q => Math.min(q.arrive ?? Infinity, q.cop ? q.cop.arrive : Infinity);
    h = foreTable() + exitHint() + `<div class="top"><h2>먼저 막을 곳${p.heading ? ` <small>${p.heading}쪽으로 이동한 것으로 보고 계산</small>` : ""}</h2>` + p.likely.top.map((x, i) => { const [q] = by.get(x.k), f = first(q), who = f === Infinity ? "막을 팀 없음" : f <= now ? "막음" : `${q.arrive !== null && q.arrive <= f ? "군" : "경찰"} ${hmUp(f)}`; return `<div data-k="${q.k}"><b>${i + 1}</b><span>${esc(q.town)} ${esc(q.road)}</span><em>${Math.round(x.p)}%</em><i class="${isOpen(q) ? "bad" : f <= now ? "ok" : ""}">${who}</i></div>`; }).join("") + "</div>";
    h += `<table><thead><tr><th>팀</th><th>막을 곳</th><th>출발</th><th>시한</th><th>도착</th><th>상태</th></tr></thead><tbody>` + rows.map(([q, s]) => `<tr data-k="${q.k}" class="${q.k === sel ? "sel" : ""}"><td class="t">${q.team === null ? (q.cop ? `경찰 ${esc(q.cop.id)}` : "없음") : unitName(p.teams[q.team].id)}</td><td>${esc(q.town)} ${esc(q.road)}<small>${esc(q.ref)} · ${grid8(q)}</small></td><td class="t">${q.stay ? "유지" : q.depart === null ? "" : hm(q.depart)}</td><td class="due">${q.due === null ? "" : hm(q.due)}</td><td class="t">${q.arrive === null ? "" : q.stay && q.arrive <= p.t ? "배치됨" : (q.team !== null && !(q.rep && q.rep.arr) && etaBox(q.team, q)) || hmUp(q.arrive)}${q.eta && q.arrive > now ? "<small>직접 입력</small>" : q.est ? "<small>추정</small>" : ""}</td><td class="s ${s.kind}">${s.text}${s.sub ? `<small>${s.sub}</small>` : ""}${act3(q.rep && { ...q.rep, id: q.id, stay: q.stay }, q.k)}</td></tr>`).join("") + "</tbody></table>";
  } else {
    const row = (k, a, n, sub, due, arr, ok, done, e, rk) => `<tr data-k="${k}"><td>${esc(n)}<small>${esc(sub)}</small></td><td class="t">${a === null ? "없음" : "경찰 " + esc(a)}</td><td class="due">${hm(due)}</td><td class="t">${arr === null ? "" : hmUp(arr)}</td><td class="s ${ok ? (done ? "cop" : "wait") : "bad"}">${ok ? (done ? "차단" : "이동 중") : a === null || arr === null ? "빈틈" : done ? "차단 · 늦음" : "늦음"}${act3(e && { ...e, police: true }, rk)}</td></tr>`;
    const hubs = hubList(), fail = hubs.filter(x => !x.ok).length;
    h = (fail ? `<p class="note">역·터미널·항구 ${fail}곳은 경찰보다 먼저 탑승할 수 있습니다. 해당 노선은 운행 중지와 하차역 확인이 필요합니다.</p>` : "") + `<table><thead><tr><th>막을 곳</th><th>팀</th><th>시한</th><th>도착</th><th>상태</th></tr></thead><tbody>` + hubs.map((x, i) => row("h" + i, x.team, hubName(x), "첫 탑승 전까지", x.due, x.arrive, x.ok, x.arrive !== null && x.arrive <= now, x.rep, "h" + x.name)).join("") + p.posts.filter(q => q.crep || q.cop).map(q => row("p" + q.k, q.cop ? q.cop.id : q.crep.id, `${q.town} ${q.road}`, `${q.ref} · 군 도착 전까지 선점`, q.enemy ?? q.due, q.cop && q.cop.arrive, !!q.cop && q.cop.arrive <= (q.enemy ?? Infinity), !!q.cop && q.cop.arrive <= now, q.crep, q.k)).join("") + (p.kind === "start" ? earlyAt(now) : []).map(q => row("e" + q.k, q.team, `${q.town} ${q.road}`, `${q.ref} · 군 포위망 완성 뒤 인계`, q.enemy, q.arrive, q.arrive !== null && q.arrive <= q.enemy, q.arrive !== null && q.arrive <= now, q.rep, q.k)).join("") + "</tbody></table>";
  }
  $("#table").innerHTML = h; $("#table").scrollTop = top;
}
const hubList = () => [...hubsAt(now)].sort((a, b) => a.ok - b.ok || a.due - b.due);
function show() { const r = $("#table tr.sel"); if (r) r.scrollIntoView({ block: "center" }); }
$("#table").onclick = e => { if (e.target.classList.contains("eta")) return; if (tab === "place") return placeClick(e); const u = e.target.closest("[data-r]"); if (u) return report(u.dataset.r, u.dataset.w, u.dataset.p); const o = e.target.closest("[data-x],[data-g],[data-o]"); if (o && $(".outs")?.contains(o)) { const d = o.dataset; if (d.o) { outAll = !outAll; return draw(true); } if (d.g) return working || guardExit(+d.g); const x = outs[+d.x]; return map.flyTo({ center: [x.lon, x.lat], zoom: 12.5, pitch: 0, duration: 1600 }); } const r = e.target.closest("[data-k]"); if (!r) return; const k = r.dataset.k; let q; if (k[0] === "c") { const c = cams[+k.slice(1)], id = `${c[0]}${c[1]}`; hidden.delete(id); map.flyTo({ center: [c[2], c[1]], zoom: 12.5, pitch: 0, duration: 1600 }); openCam(c, true); if (+r.dataset.t < now - .5) cards.get(id).past(+r.dataset.t); return; } if (/^[hesp]/.test(k)) q = k[0] === "p" ? phaseAt(now).posts.find(x => x.k === +k.slice(1)) : k[0] === "s" ? phaseAt(now).small[+k.slice(1)] : k[0] === "h" ? hubList()[+k.slice(1)] : base.early.find(x => x.k === +k.slice(1)); else { sel = +k; q = phaseAt(now).posts.find(x => x.k === sel); draw(true); } map.flyTo({ center: [q.lon, q.lat], zoom: 12.5, pitch: 50, duration: 1600 }); };
document.querySelectorAll("nav button").forEach(b => b.onclick = () => { tab = b.dataset.tab; $("#copy").textContent = tab === "cctv" ? "요청 목록 복사" : "명령 복사"; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b)); $("#table").scrollTop = 0; draw(true); });

function fit(p, ms = 1500) { map.fitBounds(p.box, { padding: { top: 30, right: 30, bottom: 30, left: innerWidth > 1100 ? 200 : 30 }, pitch: 0, bearing: 0, duration: ms }); }
let capTimer; function say(text, bad, ms = 6500) { const c = $("#caption"); c.textContent = text; c.className = bad ? "bad" : ""; c.hidden = false; clearTimeout(capTimer); if (ms) capTimer = setTimeout(() => c.hidden = true, ms); }
function marks() { const L = [[0, "발견"], [60, "배치 시한"], ...phases.slice(1).filter(p => !p.placed).map(p => [p.t, p.kind === "sight" ? "CCTV 포착" : "전진"])].filter(([t], i, a) => i !== 1 || !a.some(([u], j) => j > 1 && Math.abs(u - t) < end * .07)); let edge = -99; $("#marks").innerHTML = L.filter(([t]) => t <= end).map(([t, n]) => { const full = (t - edge) / end > .13; if (full) edge = t; return `<span data-t="${t}" style="left:${t / end * 100}%">${full ? `${n} ${hm(t)}` : ""}</span>`; }).join(""); $("#time").max = end; }
function legend() {
  const m = base.modes, r = (n, k) => `<tr><td>${n}</td>${m.map(x => `<td>${x[k] >= .5 ? Math.round(x[k]) + "km" : "-"}</td>`).join("")}</tr>`;
  $("#modes").innerHTML = r("차량", "car") + r("버스", "bus") + r("기차 (근사)", "rail") + r("배 (근사)", "ship") + r("도보", "foot");
  const k = (c, f, n, x = "") => `<li><i style="--c:${c};--f:${f};${x}"></i>${n}</li>`;
  $("#keys").innerHTML = k("#fff", C.army, "군 차단") + k("#fff", C.cop, "경찰 선점") + k("#fff", "transparent", "아직 안 막음") + k("#fff", "#c21f1f", "빈틈·늦음") + k("#ff4fb0", "#ff4fb0", "정체") + k("#fff", "#fff", "유력 경로") + k(C.run, "rgba(251,179,96,.3)", "도주자가 있을 수 있는 곳") + k(C.cop, C.cop, "역·터미널·항구", "--r:50%");
}

// ── 명령
let latest = null;                                  // traffic 은 지금 계산에 쓴 자료, latest 는 방금 받은 자료
const stamp = x => x && x.time ? ` ${x.live ? "" : `${+x.time.slice(4, 6)}/${+x.time.slice(6, 8)} `}${x.time.slice(8, 10)}:${x.time.slice(10, 12)}` : "";
async function loadTraffic(use) {
  try { latest = await fetch("/api/traffic").then(r => r.json()); } catch { latest = null; } if (use) traffic = latest;
  if (!phases.length) traffic = latest; const el = $("#traffic"), fresh = !live && latest && latest.live && traffic && latest.time !== traffic.time; el.disabled = !fresh; el.className = traffic && traffic.live ? "" : "off";
  el.textContent = fresh ? `새 실시간 교통${stamp(latest)} 반영해 다시 계산` : traffic ? traffic.note + stamp(traffic) + (traffic.share ? ` · 고속도로 ${Math.round(traffic.share[0] * 100)}% 국도 ${Math.round(traffic.share[1] * 100)}% 측정` : "") : "교통 서버에 연결되지 않음: 평소 속도로 계산";
}
$("#traffic").onclick = () => { if (!live && sim) beginSim(sim.o, sim.found); };
const useTraffic = async x => { traffic = x; if (!x || !x.s.length) return; const c = await ask("traffic", x.s); x.share = c.share; const ML = q => FC([F({ type: "MultiLineString", coordinates: q })]); map.getSource("jam").setData(ML(c.jam)); map.getSource("slow").setData(ML(c.slow)); };
async function start(o, zeroAt) {
  stop(); busy("포위망 계산 중"); zero = zeroAt; const r = await ask("start", o);
  if (r.fail) { busy(""); say(r.why, true, 0); return false; }
  phases = []; edits.clear(); fore = null; foreKey = ""; order(r); base = r; prepare(r); phases = [r]; now = 0; end = 200; sel = null; marks(); legend(); map.getSource("bases").setData(FC(r.units.map(u => PT(u.lon, u.lat)))); draw(true); fit(r); busy(""); return true;
}
function order(r) { r.teams.forEach((t, i) => { const old = phases.length ? phases[phases.length - 1].teams[i].legs : []; t.legs.forEach((l, j) => { l.order = j < old.length ? old[j].order : r.t; }); }); }
async function act(cmd, t, lat, lon, lag = 0, fix, way) {
  const b = phases.indexOf(phaseAt(t)); if (phases[b].t >= t && b) t = phases[b].t + 1; busy(cmd === "sight" ? "새 포위망 계산 중" : "전진할 길목 계산 중");
  const keep = phases.slice(b + 1); phases.length = b + 1; const leak = view(phases[b], t).leaky, r = await ask(cmd, { base: b, t, lat, lon, lag, fix, way }); busy(""); if (r.fail) { if (live) phases.push(...keep); marks(); draw(true); say(r.why, true, 9000); return null; }
  r.prior = cmd === "advance" && leak; order(r); prepare(r); phases.push(r); end = Math.max(end, Math.ceil((t + 65) / 10) * 10); marks(); return r;
}
const stays = p => p.posts.filter(q => q.team !== null && q.stay).length, movedText = p => `군 ${p.moved}팀 이동, ${stays(p) + p.wait.filter(q => q.team !== null).length}팀은 제자리${p.copMoved ? `, 경찰 ${p.copMoved}대 이동` : ""}.`;
const told = p => { if (p.partial) return p.partial.fresh ? `완전 포위는 어려워 유력 경로부터 막습니다. ${movedText(p)} 유력 경로의 ${Math.round(p.partial.pct)}%입니다.` : "지금 팀으로는 도주자를 앞지를 수 있는 길목이 없습니다. 팀은 제자리에 두고 다음 포착을 기다리세요."; if (p.same) return p.fresh ? `포위망은 그대로 둡니다. 쉬던 팀만 앞길 안쪽 ${p.fresh}곳으로 보냅니다.` : "포위망은 그대로 둡니다. 옮길 팀이 없습니다."; if (p.kind === "sight" && live) return `${p.escaped ? "기존 포위망 밖에서 포착되었습니다. " : ""}${movedText(p)} 새 길목이 모두 차단 보고될 때까지 기존 길목을 풀지 마세요.`; const n = phases[phases.indexOf(p) - 1].need; return p.kind === "sight" ? `${p.escaped ? "기존 포위망 밖에서 포착되었습니다. " : ""}CCTV 포착. 길목 ${n}곳을 ${p.need}곳으로 ${p.need < n ? "줄입니다" : "다시 짭니다"}. ${p.leaky ? "못 막는 곳이 있습니다." : `경찰이 먼저 막아 ${hmUp(p.closeAt)}에 닫힙니다.`}` : `포착 없이 전진. 예비 팀이 안쪽을 막고 수색한 뒤 ${hmUp(p.releaseAt)}에 기존 ${p.wait.length}곳을 풉니다.`; };

// ── 입력: 부대 명단은 "이름, 좌표, 팀 수, 준비시간" 한 줄씩. 좌표는 군 좌표 또는 위도, 경도
function place(text) {
  const inside = (la, lo) => la > 33.9 && la < 38.7 && lo > 124.5 && lo < 130 ? { lat: la, lon: lo } : null, m = String(text).trim().match(/^(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)$/); if (m) return inside(+m[1], +m[2]);
  try { const [lo, la] = mgrs.toPoint(String(text).replace(/\s/g, "").toUpperCase()); return inside(la, lo); } catch { return null; }
}
function roster(text, label, count, wait) {
  const out = [], names = new Set(); text.split("\n").forEach((line, i) => { if (!line.trim()) return; const f = line.split(/[,\t]/).map(x => x.trim()), no = m => { throw new Error(`${label} ${i + 1}번째 줄: ${m}`); };
    const pair = /^\d+(\.\d+)?$/.test(f[1] || "") && /^1[23]\d(\.\d+)?$/.test(f[2] || ""), at = place(pair ? `${f[1]}, ${f[2]}` : f[1] || ""), rest = f.slice(pair ? 3 : 2);
    if (!f[0]) no("이름이 없습니다"); if (names.has(f[0])) no("같은 이름이 두 번 있습니다"); if (!at) no("좌표를 읽을 수 없습니다"); if (!/^\d+$/.test(rest[0] || "") || +rest[0] < 1 || +rest[0] > 100) no("수량은 1~100 숫자로 적으세요"); if (rest[1] && !/^\d+$/.test(rest[1])) no("준비시간은 분 단위 숫자로 적으세요");
    names.add(f[0]); out.push({ name: f[0], ...at, [count]: +rest[0], prep: rest[1] ? +rest[1] : wait }); }); return out;
}
const hhmm = d => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
function openSetup() { $("#past").hidden = true; const d = new Date(); $("#found").value = hhmm(d); $("#seen").value = hhmm(new Date(d - 6e5)); $("#setup").hidden = false; }
$("#openSetup").onclick = () => { if ($("#setup").hidden) openSetup(); else $("#setup").hidden = true; };
let draft = null;
let advice = null;                                   // 추천받은 부대 위치. 지도에서 깃발을 끌어 고칠 수 있다
const flags = () => map.getSource("bases").setData(FC(advice.units.map((u, i) => PT(u.lon, u.lat, { u: i, n: u.name }))));
function showAdvice() {
  const { was, now: got, best, units, sites } = advice, line = x => `${Math.round(x.pct)}%${x.t === null ? "" : `, 평균 ${Math.round(x.t)}분`}`, up = got && (got.pct > was.pct + 3 || (got.pct > was.pct - 3 && got.t < was.t - 5));
  $("#advice").innerHTML = `<p>가상 도주자를 막은 비율<br>지금 명단 위치 <b>${line(was)}</b><br>추천 위치 <b>${line(best)}</b>${got === best ? "" : `<br>직접 옮긴 위치 <b>${got ? line(got) : "아직 계산하지 않음"}</b>`}</p>${got ? "" : '<button type="button" data-v="again">옮긴 위치로 다시 비교</button>'}<small>${got && sites.length > 1 ? `곳별: ${got.each.map((p, i) => `${i + 1}번 ${Math.round(was.each[i])}→${Math.round(p)}%`).join(", ")}. ` : ""}지도에서 깃발을 끌어 자리를 바꿀 수 있습니다. CCTV 포착 없이 처음 명령만으로 계산했습니다. 실제 도주 위치가 지킬 곳에서 멀수록 효과가 줄어듭니다.</small>${!got || up ? "" : "<small>지금 위치보다 뚜렷하게 낫지 않습니다. 옮기지 않아도 됩니다.</small>"}` + units.map(u => `<div><b>${esc(u.name)}</b> ${u.town ? `${esc(u.town)} ${esc(u.road)} 근처` : "직접 옮긴 위치"}<small>${grid8(u)}</small></div>`).join("") + `<button type="button" data-v="use">이 위치를 부대 명단에 넣기</button>`;
}
$("#advice").onclick = async e => {
  const b = e.target.closest("[data-v]"); if (!b || working || !advice) return; const { units, o, sites } = advice;
  if (b.dataset.v === "use") { $("#units").value = units.map(u => `${u.name}, ${u.lat.toFixed(5)}, ${u.lon.toFixed(5)}, ${u.teams}, ${u.prep}`).join("\n"); return say("부대 명단을 이 위치로 바꿨습니다. 실제로 대기할 수 있는 자리인지 현장에서 확인하세요."); }
  if (phases.length) return say("훈련이나 시뮬레이션을 끝낸 뒤에 쓸 수 있습니다.", true); busy("옮긴 위치로 비교하는 중 (10초쯤 걸립니다)"); const r = await ask("trial", { sites, o: { ...o, units } }); busy(""); if (r.fail) return say(r.why, true, 0); advice.now = r; showAdvice();
};
// 훈련 전에 부대를 어디에 대기시킬지: 이름, 팀 수, 준비시간은 그대로 두고 자리만 고른다
$("#suggest").onclick = async () => {
  const no = m => say(m, true, 0); if (working) return; if (phases.length) return no("훈련이나 시뮬레이션을 끝낸 뒤에 쓸 수 있습니다."); let units; try { units = roster($("#units").value, "부대", "teams", 15); if (!units.length) throw new Error("부대를 한 줄 이상 입력하세요."); if (units.reduce((n, u) => n + u.teams, 0) > 200) throw new Error("군 팀은 모두 합해 200팀까지 계산할 수 있습니다."); } catch (x) { return no(x.message); }
  const lines = ($("#sites").value.trim() || $("#spot").value.trim()).split("\n").filter(x => x.trim()), sites = lines.map(place); if (!lines.length) return no("지킬 곳의 좌표를 적으세요."); if (sites.length > 5) return no("지킬 곳은 5곳까지 넣을 수 있습니다."); const wrong = sites.findIndex(x => !x); if (wrong >= 0) return no(`지킬 곳 ${wrong + 1}번째 줄의 좌표를 읽을 수 없습니다.`);
  busy("대기 위치 찾는 중 (30초쯤 걸립니다)"); await loadTraffic(false); if (latest && latest.s.length) await useTraffic(latest); await loadCams(false); await camReady; const v = id => Math.max(+$(id).min, Math.min(+$(id).max, +$(id).value || 0)) / 100, r = await ask("standby", { sites, o: { gap: 10, inner: 0, fug: v("#fug"), arm: v("#arm"), move: 2, issued: 0, police: [], units } }); busy(""); if (r.fail) return no(r.why);
  advice = { units: r.units, was: r.was, now: r.now, best: r.now, sites, o: { gap: 10, inner: 0, fug: v("#fug"), arm: v("#arm"), move: 2, issued: 0, police: [] } }; showAdvice(); flags();
  const box = new maplibregl.LngLatBounds(); [...r.units, ...sites].forEach(u => box.extend([u.lon, u.lat])); map.fitBounds(box, { padding: { top: 60, bottom: 60, left: 60, right: innerWidth > 1100 ? 440 : 60 }, pitch: 0, duration: 1200 });
};
$("#setup").onsubmit = async e => {
  e.preventDefault(); const warn = m => say(m, true, 0), mock = e.submitter && e.submitter.id === "mock"; let units, police, at = null;
  try { units = roster($("#units").value, "부대", "teams", 15); police = roster($("#police").value, "경찰", "cars", 4); if (!units.length && !mock) throw new Error("부대를 한 줄 이상 입력하세요."); if (new Set([...units, ...police].map(u => u.name)).size < units.length + police.length) throw new Error("부대와 경찰의 이름이 겹칩니다."); if (units.reduce((n, u) => n + u.teams, 0) > 200) throw new Error("군 팀은 모두 합해 200팀까지 계산할 수 있습니다."); } catch (x) { return warn(x.message); }
  const spot = $("#spot").value.trim(); if (spot && !(at = place(spot))) return warn("도주 위치 좌표를 읽을 수 없습니다. 지도에서 고르려면 비워 두세요.");
  const d = new Date(); d.setHours(...$("#found").value.split(":").map(Number), 0, 0); if (d - Date.now() > 60000) d.setDate(d.getDate() - 1);
  const m = v => { const [a, b] = v.split(":").map(Number); return a * 60 + b; }, gap = (m($("#found").value) - m($("#seen").value) + 1440) % 1440, v = id => Math.max(+$(id).min, Math.min(+$(id).max, +$(id).value || 0));
  if (gap > 55) return warn("마지막 확인과 발견 사이가 55분을 넘으면 60분 배치로 둘러쌀 수 없습니다. 최근 위치를 입력하세요.");
  if (!mock && (Date.now() - d) / 60000 > 55) return warn("발견한 지 55분이 넘었습니다. 최근 확인 위치와 시각으로 다시 입력하세요.");
  if (mock) { const o = { gap, inner: 20, fug: v("#fug") / 100, arm: v("#arm") / 100, move: +$("#move").value, ...(units.length ? { units, police } : FAKE) }; draft = { sim: true, found: +d, o }; $("#setup").hidden = true; if (at) return beginSim({ ...o, ...at }, +d); return pick("site", "지도에서 가상 도주 위치를 클릭하세요"); }
  if (live && !confirm("진행 중인 훈련을 끝내고 새로 시작할까요? 따로 저장하지 않은 기록은 지워집니다.")) return;
  save("roster", { units: $("#units").value, police: $("#police").value, move: $("#move").value, nomap: $("#nomap").checked });
  draft = { found: +d, o: { gap, units, police, inner: 20, fug: v("#fug") / 100, arm: v("#arm") / 100, move: +$("#move").value } }; $("#setup").hidden = true;
  if (at) begin(at); else pick("site", "지도에서 마지막 확인 위치를 클릭하세요");
};
async function begin(at) {
  busy("교통 자료 확인 중"); await loadTraffic(false); const tr = latest, had = live; if (had) { await saving; await fetch("/api/finish", { method: "POST" }); revision = "0"; track.path = []; if (!track.own) refPhoto = null; }
  const issued = Math.max(0, (Date.now() - draft.found) / 60000), o = { ...draft.o, ...at, issued }; live = null; endSim(); await useTraffic(tr); const f = new Date(draft.found);
  if (!await start(o, f.getHours() * 60 + f.getMinutes())) { liveUI(); return; }
  live = { id: Date.now(), found: draft.found, start: o, events: [], reports: {}, log: [], mark: mark(phases[0]) }; tracks = [tr]; await save("traffic", tracks); await save("session", live); goLive(); say(first(), false, 9000);
}
function liveUI() { document.body.classList.toggle("replay", !!replay); document.body.classList.toggle("live", !!live && !replay); document.body.classList.toggle("sim", !!sim); $("#mode").textContent = replay ? `지난 훈련 다시 보기 ${dayText(live.found)}` : live ? "실제 시각" : sim ? "시뮬레이션" : ""; $("#keep").hidden = $("#finish").hidden = $("#preview").hidden = !live || !!replay; $("#leave").hidden = !sim && !replay; $("#leave").textContent = replay ? "다시 보기 끝내기" : "시뮬레이션 끝내기"; $("#openSetup").hidden = $("#openPast").hidden = !!replay; $("#play").hidden = !!live && follow && !replay; playText(); }
function goLive() { follow = true; now = clock(); end = Math.max(end, Math.ceil((now + 30) / 10) * 10); marks(); liveUI(); draw(true); }
// 기록은 누를 때만 저장한다. 진행 중인 훈련은 새로고침해도 이어지도록 임시로만 두고, 끝내면 지운다
async function keepRecord() { await saving; const r = await fetch("/api/keep", { method: "POST" }).catch(() => null); if (!r || !r.ok) { say("기록을 저장하지 못했습니다. 서버 창이 켜져 있는지 확인하세요.", true, 0); return false; } return true; }
$("#keep").onclick = async () => { if (live && await keepRecord()) say('지금까지의 기록을 저장했습니다. "지난 훈련"에서 볼 수 있습니다. 이후 내용은 다시 눌러야 저장됩니다.', false, 9000); };
$("#finish").onclick = () => {
  const el = $("#done"); if (!el.hidden) return el.hidden = true; $("#setup").hidden = $("#past").hidden = true; el.hidden = false; $("#caption").hidden = true; el.innerHTML = '<p><b>훈련을 끝낼까요?</b></p><p>저장하지 않으면 이 훈련의 기록은 지워지고 되돌릴 수 없습니다.</p><div><button data-d="keep">저장하고 끝내기</button><button data-d="drop">저장하지 않고 끝내기</button><button data-d="no">계속하기</button></div>';
  el.onclick = async e => { const b = e.target.closest("[data-d]"); if (!b || working) return; const k = b.dataset.d; if (k === "no") return el.hidden = true; if (k === "keep" && !await keepRecord()) return; await saving; const r = await fetch("/api/finish", { method: "POST" }).catch(() => null); if (!r || !r.ok) return say("훈련을 끝내지 못했습니다. 서버 창을 확인하세요.", true, 0); location.reload(); };
};
async function resume(x) {                          // 화면이나 컴퓨터가 꺼졌다 켜져도 같은 입력으로 다시 계산해 이어 간다
  const same = await rebuild(x, await fetch("/api/load/traffic").then(r => r.json()) || []); if (same === null) return false;
  live = x; goLive(); fit(phases[phases.length - 1]); loadTraffic(false); if (same === false) say("그동안 프로그램의 계산이 바뀌어 명령이 저장 당시와 다릅니다. 현장에 내린 명령과 비교하세요.", true, 0); return same === false ? "changed" : true;
}
// 저장된 입력으로 모든 단계를 다시 계산한다. null: 못 함, false: 저장 당시와 명령이 다름, undefined: 비교할 기록이 없음
const mark = p => p.posts.map(q => `${q.k}:${q.team ?? "-"}`).join();
async function rebuild(x, roads) {
  tracks = roads; while (tracks.length <= x.events.length) tracks.push(null); await useTraffic(tracks[0]); const f = new Date(x.found); let same = x.mark ? true : undefined;
  if (!await start(x.start, f.getHours() * 60 + f.getMinutes())) return null; const check = (p, m) => { if (m && mark(p) !== m) same = false; }; check(phases[0], x.mark);
  for (const [i, e] of x.events.entries()) {
    if (tracks[i + 1]) await useTraffic(tracks[i + 1]); const r = e.list ? await putTeams(e.t, e.list, e.cmd) : await act(e.cmd, e.t, e.lat, e.lon, e.lag, e.fix, e.way); if (!r) { say("저장된 훈련을 끝까지 불러오지 못했습니다. 앞 단계까지만 표시합니다.", true, 0); return null; }
    if (!e.list) r.prior = e.prior; check(r, e.mark); }
  return same;
}
async function command(cmd, at, lag = 0, way) {           // 실제 사용 중의 CCTV 포착·전진
  if (replay) return; follow = true; busy("교통 자료 확인 중"); await loadTraffic(false); const tr = latest && latest.s.length ? latest : traffic; await useTraffic(tr);
  const t = clock(), p = phases[phases.length - 1], fix = fixes(p, t), r = await act(cmd, t, at && at.lat, at && at.lon, lag, fix, way); if (!r) { draw(true); return; }
  renew(live.reports, r);
  live.events.push({ cmd, t: r.t, lat: at && at.lat, lon: at && at.lon, lag, fix, way, prior: r.prior, mark: mark(r) }); const kept = tracks.filter(Boolean).pop(); tracks.push(tr && kept && tr.time === kept.time && tr.s.length === kept.s.length ? null : tr); goLive(); fit(r); say(told(r), r.partial ? r.partial.pct < 1 : r.leaky, 12000); await save("traffic", tracks); await save("session", live);
}
$("#copy").onclick = async () => {
  if (tab === "cctv") { const L = askText(); try { await copyText(L.join("\n")); return say(`확인할 CCTV ${L.length - 1}곳을 복사했습니다.`); } catch { return say("복사하지 못했습니다. 화면을 한 번 클릭한 뒤 다시 누르세요.", true); } }
  const p = view(phaseAt(now), now), L = [`포위망 명령 ${hm(p.t)} 기준`]; for (const q of p.posts) if (q.team !== null) L.push(`${unitName(p.teams[q.team].id)}: ${q.town} ${q.road} (${grid8(q)}) ${q.stay ? "현 위치 유지" : `${q.hold ? "전체 차단 확인 뒤 출발" : hm(q.depart) + " 출발"}, ${q.due === null ? "" : hm(q.due) + "까지 차단"}`}`);
  for (const q of p.posts) if (q.cop) L.push(`경찰 ${q.cop.id}: ${q.town} ${q.road} (${grid8(q)}) ${q.enemy === null ? "" : hm(q.enemy) + "까지 "}선점, 군 도착 시 인계`); for (const s of p.small || []) if (s.arrive != null) L.push(`${s.team !== undefined ? unitName(p.teams[s.team].id) : s.who}: ${s.town} ${s.road} (${grid8(s)}) ${hm(s.due)}까지 차단`);
  if (p.kind === "start") for (const h of hubsAt(now)) if (h.team !== null) L.push(`경찰 ${h.team}: ${hubName(h)} ${hm(h.due)}까지 차단`);
  try { await copyText(L.join("\n")); say(`명령 ${L.length - 1}건을 복사했습니다.`); } catch { say("복사하지 못했습니다. 화면을 한 번 클릭한 뒤 다시 누르세요.", true); }
};
// ── 도착 시각 직접 입력: 비우면 계산한 예상 시각을 쓴다
const canEta = () => live && !replay && follow, etaBox = (i, q) => canEta() && q && q.arrive != null && !(q.arrive <= now) ? `<input class="eta" data-i="${i}" inputmode="numeric" maxlength="5" aria-label="도착 시각" title="도착 시각을 적으세요. 비우면 계산한 시각을 씁니다" placeholder="${hmUp(q.arrive)}" value="${q.eta ? hmUp(q.arrive) : ""}">` : null;
function clockAt(text) { const m = /^(\d{1,2}):?(\d{2})$/.exec(text.trim()); if (!m || +m[1] > 23 || +m[2] > 59) return null; return now + ((+m[1] * 60 + +m[2] - zero - now + 2160) % 1440 + 1440) % 1440 - 720; }   // 지금에서 가장 가까운 그 시각
async function setEta(i, text) {
  const eta = text.trim() ? clockAt(text) : null; if (text.trim() && eta === null) { say("도착 시각은 0940 또는 09:40처럼 적으세요.", true); return draw(true); }
  if (edits.has(i)) { edits.get(i).eta = eta; edits.get(i).go = true; return draw(true); }
  const p0 = phaseAt(now), [lon, lat] = teamAt(view(p0, now), p0, i, now); return applyList([{ i, lat, lon, go: true, est: true, ...(eta === null ? {} : { eta }) }]);
}
$("#table").addEventListener("change", e => { if (e.target.classList.contains("eta") && !working) setEta(+e.target.dataset.i, e.target.value); });
$("#table").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.classList.contains("eta")) e.target.blur(); });
$("#table").addEventListener("focusout", e => { if (e.target.classList.contains("eta")) setTimeout(() => { if (!working) draw(true); }, 50); });
// ── 팀 위치 직접 수정: 지도에서 끌거나 좌표를 붙여 넣어 모아 두었다가 한 번에 적용한다. 명령은 그대로 두고 도착 시각만 고친다
const edits = new Map(); let dragging = null, pasted = "";              // edits: 팀 번호 → {lat, lon, go}
const teamAt = (p, p0, i, t) => { const { w } = whereNow(p, p0, i, t), u = base.units[p.teams[i].unit]; return w ? w.xy : [u.lon, u.lat]; };
const jobOf = (p, i) => p.posts.find(q => q.team === i) || p.wait.find(q => q.team === i) || (p.small || []).find(q => q.team === i) || null;
function pins(p, p0, t) {
  if (tab !== "place") return map.getSource("pins").setData(FC([]));
  const at = new Map(), all = p.teams.map((_, i) => i), busy = all.filter(i => jobOf(p, i)); [...busy, ...all.filter(i => !busy.includes(i))].forEach(i => { const e = edits.get(i), xy = e ? [e.lon, e.lat] : teamAt(p, p0, i, t), k = xy.map(v => v.toFixed(4)).join(); if (at.has(k)) at.get(k).all.push(i); else at.set(k, { i, xy, all: [i], e: !!e }); });
  map.getSource("pins").setData(FC([...at.values()].map(q => PT(...q.xy, { all: q.all.join(), e: q.e, n: unitName(p.teams[q.i].id) + (q.all.length > 1 ? ` 외 ${q.all.length - 1}` : "") }))));
}
function edit(i, lat, lon, go) { const old = edits.get(i); edits.set(i, { ...old, lat, lon, go: go ?? (old ? old.go : !!jobOf(phaseAt(now), i)) }); draw(true); }
function dragPins() {
  // 팀 표시는 어느 탭에서나 끌 수 있다. 한 자리에 모인 팀은 함께 움직이고, Shift를 누르면 한 팀만 움직인다. 훈련 전에는 추천받은 부대 깃발을 끈다
  const grab = (e, ids, base) => { if (dragging || picking || working || replay || !ids.length || (e.points && e.points.length > 1)) return; e.preventDefault(); stop(); dragging = { ids: e.originalEvent && e.originalEvent.shiftKey ? ids.slice(0, 1) : ids, from: e.point, moved: false, base }; };
  const team = e => { const q = e.features[0].properties; if (phases.length) grab(e, q.all === undefined ? (q.tm >= 0 ? [q.tm] : []) : String(q.all).split(",").map(Number)); }, flag = e => { const f = e.features[0]; if (!phases.length) return advice && grab(e, [f.properties.u], true);
    const p0 = phaseAt(now), v = view(p0, now), [x, y] = f.geometry.coordinates; grab(e, p0.teams.map((_, i) => i).filter(i => { const a = teamAt(v, p0, i, now); return a && Math.hypot((a[0] - x) * 91, (a[1] - y) * 111) < .5; })); };   // 부대 깃발: 아직 부대에 있는 팀
  const move = e => { const d = dragging; if (!d || (!d.moved && Math.hypot(e.point.x - d.from.x, e.point.y - d.from.y) < 6)) return; const { lat, lng: lon } = e.lngLat; map.getCanvas().style.cursor = "grabbing";
    if (d.base) { d.moved = true; Object.assign(advice.units[d.ids[0]], { lat, lon, town: null }); return flags(); }
    if (!d.moved) { d.moved = true; if (tab !== "place") $("nav [data-tab=place]").click(); } const p0 = phaseAt(now); for (const i of d.ids) { const old = edits.get(i); edits.set(i, { ...old, lat, lon, go: old ? old.go : !!jobOf(p0, i) }); } pins(view(p0, now), p0, now); };
  const up = () => { if (!dragging) return; const d = dragging; dragging = null; map.getCanvas().style.cursor = ""; if (d.moved) { if (d.base) { advice.now = null; showAdvice(); } else draw(true); } };
  for (const ev of ["mousedown", "touchstart"]) { for (const l of ["pins", "teams", "posts"]) map.on(ev, l, team); map.on(ev, "bases", flag); }
  map.on("mousemove", move); map.on("touchmove", move); map.on("mouseup", up); map.on("touchend", up); addEventListener("mouseup", () => setTimeout(up));
}
// 붙여 넣은 글: 한 줄에 "1중대 3팀, 좌표" 또는 "1중대 3팀, 좌표, 대기"
function readPaste(text) {
  const p = phaseAt(now), key = s => { const m = /^(.*?)[\s-]*(\d+)$/.exec(String(s).replace(/팀\s*$/, "").trim()); return m ? `${m[1].replace(/\s|부대$/g, "")}|${+m[2]}` : String(s); }, name = new Map(), twice = new Set(); p.teams.forEach((x, i) => { const k = key(unitName(x.id)); if (name.has(k)) twice.add(k); name.set(k, i); });
  const out = []; text.split("\n").forEach((line, n) => { if (!line.trim()) return; const no = m => { throw new Error(`${n + 1}번째 줄: ${m}`); }, m = /^(.+?팀|[^,\t:]+?)\s*[,:\t ]\s*(.+)$/.exec(line.trim()); if (!m) no("팀 이름과 좌표를 쉼표로 나누어 적으세요"); const k = key(m[1]), stay = /[,\s]*(대기|정지|머묾)\s*$/.test(m[2]), at = place(m[2].replace(/[,\s]*(대기|정지|머묾|이동)\s*$/, "")); if (twice.has(k)) no(`"${m[1]}"에 맞는 팀이 둘 이상입니다`); if (!name.has(k)) no(`"${m[1]}" 팀이 없습니다`); if (!at) no("좌표를 읽을 수 없습니다"); out.push([name.get(k), at, !stay && !!jobOf(p, name.get(k))]); });
  return out;
}
function placeTable(p, p0) {
  const can = !replay, job = i => { const q = jobOf(p, i); return q ? `${esc(q.town)} ${esc(q.road)}` : "맡은 곳 없음"; }, checked = new Map(); for (const q of phases) if (q.placed && !q.filled && q.t <= now) for (const d of q.placed) if (!d.est) checked.set(d.i, q.t);
  let h = can ? `<div class="spot"><p>지도에서 팀을 끌어 옮기거나, 무전으로 받은 좌표를 붙여 넣으세요. 여러 팀을 모아 한 번에 적용할 수 있습니다.</p><textarea id="paste" rows="3" spellcheck="false" placeholder="1중대 3팀, 35.24, 126.70&#10;2중대 1팀, 52S CD 1234 5678, 대기">${esc(pasted)}</textarea><button data-e="read">붙여 넣은 위치 읽기</button></div>` : "";
  if (edits.size) h += `<div class="spot on"><h3>아직 적용하지 않은 위치 ${edits.size}팀</h3>${[...edits].map(([i, e]) => { const has = !!jobOf(p, i); return `<div><b data-f="${i}">${unitName(p.teams[i].id)}</b><small>${grid8(e)}</small><button data-e="go" data-i="${i}" ${has ? "" : "disabled"} class="${e.go ? "on" : ""}">길목으로 이동 중</button><button data-e="stay" data-i="${i}" class="${e.go ? "" : "on"}">여기서 대기</button>${live && has && e.go ? `<label>도착 <input class="eta" data-i="${i}" inputmode="numeric" maxlength="5" placeholder="계산" value="${e.eta == null ? "" : hm(e.eta)}"></label>` : ""}<button data-e="drop" data-i="${i}">취소</button></div>`; }).join("")}<p>"여기서 대기"로 두면 그 팀이 맡은 길목은 빈 곳이 됩니다.${live ? " 도착 시각을 비우면 새 위치에서 계산합니다." : ""}</p><button class="main" data-e="apply">지금 위치로 적용</button><button data-e="clear">모두 취소</button></div>`;
  const holes = p.posts.filter(isOpen).length; if (can && !edits.size && holes) h += `<div class="spot"><p>뚫린 길목이 ${holes}곳 있습니다. 다른 팀은 그대로 두고, 제시간에 닿는 남는 팀만 골라 보냅니다.</p><button class="main" data-e="fill">뚫린 곳에 남는 팀 보내기</button></div>`;
  return h + `<table><thead><tr><th>팀</th><th>맡은 길목</th><th>도착</th><th>위치 확인</th>${can ? "<th></th>" : ""}</tr></thead><tbody>` + p.teams.map((x, i) => [x, i]).sort((a, b) => a[0].unit - b[0].unit || a[1] - b[1]).map(([x, i]) => { const q = jobOf(p, i), late = q && q.arrive !== null && q.enemy != null && q.arrive > q.enemy; return `<tr data-f="${i}"><td class="t">${unitName(x.id)}</td><td>${job(i)}</td><td class="t ${late ? "s bad" : ""}">${!q || q.arrive == null ? "" : q.arrive <= now ? "도착" : etaBox(i, q) || hmUp(q.arrive)}${q && q.eta && q.arrive > now ? "<small>직접 입력</small>" : ""}</td><td class="t">${checked.has(i) ? hm(checked.get(i)) : "계산값"}</td>${can ? `<td><button data-e="pick" data-i="${i}">지도에서 찍기</button></td>` : ""}</tr>`; }).join("") + "</tbody></table>";
}
$("#table").addEventListener("input", e => { if (e.target.id === "paste") pasted = e.target.value; });
function placeClick(e) {
  const b = e.target.closest("[data-e]"), f = e.target.closest("[data-f]");
  if (!b) { if (f) { const i = +f.dataset.f, p0 = phaseAt(now), g = edits.get(i); map.flyTo({ center: g ? [g.lon, g.lat] : teamAt(view(p0, now), p0, i, now), zoom: 12, pitch: 0, duration: 1400 }); } return; }
  if (working || replay) return; const i = +b.dataset.i, k = b.dataset.e; stop();
  if (k === "read") { try { const L = readPaste(pasted); if (!L.length) return say("붙여 넣은 위치가 없습니다.", true); for (const [n, at, go] of L) edits.set(n, { ...at, go }); pasted = ""; say(`${L.length}팀 위치를 읽었습니다. 지도에서 확인하고 적용하세요.`); return draw(true); } catch (x) { return say(x.message, true, 0); } }
  if (k === "go" || k === "stay") { edits.get(i).go = k === "go"; return draw(true); }
  if (k === "drop") { edits.delete(i); return draw(true); } if (k === "clear") { edits.clear(); return draw(true); }
  if (k === "pick") return pick(i, `${unitName(phaseAt(now).teams[i].id)}의 지금 위치를 지도에서 클릭하세요`);
  if (k === "apply") return applyEdits(); if (k === "fill") return fillGaps();
}
const applyEdits = async () => { if (await applyList([...edits].map(([i, e]) => ({ i, lat: e.lat, lon: e.lon, go: e.go, ...(e.eta == null || !e.go ? {} : { eta: e.eta }) })))) { edits.clear(); draw(true); } };
async function applyList(list) {
  const p = await putTeams(live ? clock() : now, list); if (!p) { draw(true); return null; }
  if (live) { renew(live.reports, p); live.events.push({ cmd: "place", t: p.t, list, mark: mark(p) }); tracks.push(null); goLive(); await save("session", live); } else { now = p.t; draw(true); }
  const v = view(p, now), late = p.placed.filter(d => { const q = d.k != null && v.posts.find(x => x.k === d.k); return q && q.enemy != null && q.arrive > q.enemy; }), left = p.placed.filter(d => d.how === "here").length;
  say(`${list.every(x => x.est) ? `${unitName(p.teams[list[0].i].id)}: ${list[0].eta == null ? "계산한 도착 시각으로 되돌렸습니다" : `${hm(list[0].eta)} 도착으로 ${list[0].eta <= p.t ? "기록했습니다" : "바꿨습니다"}`}.` : `${list.length}팀 위치를 반영했습니다.`}${late.length ? ` ${late.map(d => unitName(p.teams[d.i].id)).slice(0, 3).join(", ")}${late.length > 3 ? ` 외 ${late.length - 3}팀` : ""}은 도주자보다 늦을 수 있습니다.` : ""}${left ? ` ${left}팀은 그 자리에 대기합니다.` : ""}`, late.length > 0, 9000); return p;
}
async function putTeams(t, list, cmd = "place") {                    // 앞 단계를 복사해 팀 위치와 도착 시각만 바꾼 단계를 만든다
  const b = phases.indexOf(phaseAt(t)), p0 = phases[b]; if (t <= p0.t) t = p0.t + .001; busy("팀 위치 반영 중"); const r = await ask(cmd, { base: b, t, list }); busy(""); if (r.fail) { say(r.why, true, 0); return null; }
  const share = new Map(p0.posts.map(q => [q.k, q.share])), p = { ...p0, t, posts: r.posts.map(q => ({ ...q, share: share.get(q.k) ?? q.share })), wait: p0.wait.length ? r.wait : p0.wait, small: p0.small && r.small, teams: r.teams, partial: p0.partial && { ...p0.partial, pct: r.pct }, meet: p0.meet === undefined ? undefined : r.meet, placed: r.done, filled: cmd !== "place", guarded: cmd === "guard", root: rootOf(p0), site: null };
  phases.length = b + 1; order(p); closing(p); phases.push(p); return p;
}
// 새 명령이나 위치 수정 뒤에 남길 현장 보고. 옮긴 팀의 예전 보고는 지운다
function renew(reports, p) {
  if (!p.placed) { for (const q of p.posts) if (q.team !== null && !q.stay) delete reports[rkey(p.teams[q.team].id, q.k)]; return; }
  for (const d of p.placed) { const id = p.teams[d.i].id; if (!d.est) for (const k in reports) if (k.startsWith(id + "|")) delete reports[k]; const key = d.k != null ? d.k : d.small ? smallKey({ lat: d.small[0], lon: d.small[1] }) : null; if (key !== null && d.how === "at") reports[rkey(id, key)] = { arr: d.at ?? p.t }; else if (key !== null && d.how === "go" && !d.est && d.at <= p.t + .01) reports[rkey(id, key)] = { dep: d.at }; }
}
async function fillGaps() {
  const t = live ? clock() : now, p0 = phaseAt(t), v = view(p0, t), out = live ? fixes(p0, t).out : [], p = await putTeams(t, { open: v.posts.filter(isOpen).map(q => q.k), out }, "fill"); if (!p) return;
  if (live) { renew(live.reports, p); live.events.push({ cmd: "fill", t: p.t, list: { open: v.posts.filter(isOpen).map(q => q.k), out }, mark: mark(p) }); tracks.push(null); goLive(); await save("session", live); } else { now = p.t; draw(true); }
  say(recap(p), false, 15000);
}

// ── 지난 훈련 다시 보기
const dayText = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${hhmm(d)}`; };
$("#openPast").onclick = async () => {
  const el = $("#past"); if (!el.hidden) return el.hidden = true; $("#setup").hidden = true; const L = await fetch("/api/records").then(r => r.ok ? r.json() : null).catch(() => null); if (!L) return say("지난 훈련을 읽지 못했습니다. 서버 창이 켜져 있는지 확인하세요.", true);
  if (live) L.unshift({ id: "", found: live.found, seen: live.events.filter(e => e.cmd === "sight").length, placed: live.events.filter(e => e.cmd === "place").length, reports: live.log.length });
  el.innerHTML = `<header><b>지난 훈련</b><button data-id="x">닫기</button></header>` + (L.length ? L.map(x => `<div><span>${dayText(x.found)} 발견${x.id === "" ? " (진행 중)" : ""}<small>CCTV 포착 ${x.seen}번, 위치 수정 ${x.placed}번, 현장 보고 ${x.reports}건</small></span><button class="main" data-id="${esc(x.id)}" data-done="${x.done || ""}">다시 보기</button></div>`).join("") : `<p>저장된 훈련이 없습니다. 실제 훈련 중에 "기록 저장"을 누르거나, 끝낼 때 "저장하고 끝내기"를 누르면 여기에 남습니다. 시뮬레이션은 저장하지 않으며, 끝난 직후 "다시 보기"로 볼 수 있습니다.</p>`); el.hidden = false;
};
$("#past").onclick = async e => {
  const b = e.target.closest("[data-id]"); if (!b || working) return; $("#past").hidden = true; const id = b.dataset.id; if (id === "x") return; await saving;
  const get = n => fetch(id ? `/api/record/${id}/${n}` : `/api/load/${n}`).then(r => r.json()).catch(() => null), [x, roads] = await Promise.all([get("session"), get("traffic")]); if (!x) return say("기록을 읽지 못했습니다.", true, 0);
  stop(); stopTrack(); endSim(); unpick(); for (const k of [...cards.keys()]) closeCam(k); live = null; replay = { end: 0, x }; const same = await rebuild(x, roads || []); if (same === null) return setTimeout(() => location.reload(), 4000);
  const lastT = Math.max(0, ...x.log.map(l => l[0]), ...x.events.map(v => v.t)), over = ((+b.dataset.done || Date.now()) - x.found) / 60000; replay.end = Math.max(lastT + 1, Math.min(over, lastT + 60)); live = { ...x, reports: {} }; follow = false; now = 0; end = replay.end; marks(); liveUI(); draw(true); fit(phases[0]);
  say(same === false ? "그동안 계산 방식이 바뀌어, 아래 명령은 훈련 당시 명령과 다릅니다." : same === undefined ? "예전 기록이라 당시 명령과 같은지 확인할 수 없습니다. 지금 계산 방식으로 다시 만든 화면입니다." : "아래 재생을 누르거나 막대를 움직이세요.", same === false, 12000);
};
function reportsAt(t) {                               // 그 시각까지 들어온 보고만 순서대로 다시 쌓는다
  const out = {}, L = [...replay.x.log.map(l => [l[0], 1, l]), ...phases.slice(1).map(p => [p.t, 0, p])].filter(q => q[0] <= t).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [, kind, x] of L) if (!kind) renew(out, x); else if (x[1] === "undo") delete out[x[2]]; else out[x[2]] = { ...out[x[2]], [x[1]]: x[1] === "out" ? true : x[0] }; return out;
}
const recap = p => p.filled ? `${hm(p.t)} ${p.guarded ? "나들목에 남는 팀 세우기" : "뚫린 곳에 남는 팀 보내기"}: ${p.placed.filter(d => d.how === "sent").map(d => { const q = p.posts.find(x => x.k === d.k); return `${unitName(p.teams[d.i].id)} → ${q.town} ${q.road} (${hmUp(q.arrive)} 도착)`; }).join(", ")}. 해당 팀에 무전으로 알리세요.` : p.placed ? `${hm(p.t)} ${p.placed.every(d => d.est) ? "도착 시각 입력" : "팀 위치 수정"}: ${p.placed.map(d => unitName(p.teams[d.i].id)).slice(0, 4).join(", ")}${p.placed.length > 4 ? ` 외 ${p.placed.length - 4}팀` : ""}` : p.kind === "sight" ? `${hm(p.seen)} CCTV 포착${p.cam ? ` (${p.cam})` : ""}, ${hm(p.t)} 명령. ${movedText(p)}` : `${hm(p.t)} 포착 없이 전진`;
// ── CCTV: 지도를 키우면 점으로 보이고, 더 키우면 화면 가운데에서 가까운 곳부터 실제 영상을 띄운다
let cams = [], camAsked = 0, camReady = null, looked = "", lookList = null;
const rewinds = n => !window.PAGES && n.slice(0, 8).includes("국도");                       // 국도 카메라는 지난 15분을 남겨 두고, 고속도로 카메라는 실시간만 된다
// 고속도로에서 포착했을 때: 앞쪽 나들목마다 언제 빠질 수 있는지, 어느 카메라를 보고 어디를 막을지
let outs = [], outKey = "", outAll = false;
async function askExits() {
  if (!phases.length || working || !cams.length) return; const p0 = phaseAt(now), b = phases.indexOf(p0), key = `${b}|${p0.t}|${Math.floor(now / 3)}`; if (key === outKey) return; outKey = key; await camReady;
  const out = live ? fixes(p0, now).out : [], x = await ask("exits", { base: b, t: now, out }); if (key !== outKey) return; const had = outs.length; outs = x.fail ? [] : x.list; if (had || outs.length) draw(true);
}
const camBtn = q => cams[q.i] ? `<button data-k="c${q.i}" data-t="${q.from}">${hm(q.from)}~${hm(q.to)} ${esc(cams[q.i][0].replace(/^\[[^\]]*\]\s*/, ""))}</button>` : "";
// 고속도로마다 다음에 지나야 하는 카메라. 모두 안 보여야 나들목으로 빠졌다고 의심할 수 있다 (분기점에서 갈아탔을 수 있으므로)
function exitHint() {
  const by = new Map(); for (const x of outs) if (x.next && (x.top || !by.size) && x.next.to > now - 3 && cams[x.next.i] && !by.has(x.high)) by.set(x.high, x.next); if (!by.size) return "";
  const L = [...by].slice(0, 3); return `<div class="top"><h2>고속도로 이탈 확인</h2><p class="note">아래 카메라${L.length > 1 ? " 어디에도" : "에"} 제시간에 안 보이면 그 앞 나들목에서 빠졌을 수 있습니다. 볼 국도 카메라는 CCTV 확인 탭에 있습니다.</p>` + L.map(([n, q]) => `<div data-k="c${q.i}" data-t="${q.from}"><b>·</b><span>${esc(cams[q.i][0])}</span><i>${hm(q.from)}~${hm(q.to)}</i></div>`).join("") + "</div>";
}
function exitTable() {
  if (!outs.length) return ""; const L = outs.filter(x => (outAll || x.top) && x.to > now - 20), more = outs.filter(x => !x.top).length, p = phaseAt(now);
  return `<div class="spot outs"><h3>고속도로에서 빠졌다면</h3><p>"계속 달리면" 카메라 어디에도 제시간에 안 보이면 나들목으로 빠진 것을 의심하고, 국도 카메라를 확인하세요. 고속도로 카메라는 실시간만 볼 수 있습니다.</p>` + L.map(x => { const i = outs.indexOf(x); return `<div><b data-x="${i}">${hm(x.from)}~${hm(x.to)}</b><small>${esc(x.town)} ${esc(x.road)}${x.high ? ` · ${esc(x.high)}` : ""} · ${grid8(x)}</small>${x.held !== null ? `<i>${unitName(p.teams[x.held].id)} 근처 차단</i>` : x.team !== null && !replay ? `<button class="main" data-g="${i}">${unitName(p.teams[x.team].id)} 보내기 (${hmUp(x.arrive)} 도착)</button>` : "<i>먼저 닿는 남는 팀 없음</i>"}<p>${x.next ? `계속 달리면 ${camBtn(x.next)}` : ""}${x.cams.length ? ` 빠졌으면 ${x.cams.slice(0, 4).map(camBtn).join("")}` : " 나온 길 15분 안에 국도 카메라가 없습니다."}</p></div>`; }).join("") + (more ? `<button data-o="1">${outAll ? "가까운 곳만 보기" : `다른 나들목 ${more}곳 더 보기`}</button>` : "") + `</div>`;
}
async function guardExit(i) {
  const x = outs[i], t = live ? clock() : now, list = [{ i: x.team, k: x.k }], p = await putTeams(t, list, "guard"); if (!p) return;
  if (live) { renew(live.reports, p); live.events.push({ cmd: "guard", t: p.t, list, mark: mark(p) }); tracks.push(null); goLive(); await save("session", live); } else { now = p.t; draw(true); } say(recap(p), false, 15000);
}
async function lookup() { if (!phases.length || working) return; const b = phases.indexOf(rootOf(phaseAt(now))), key = `${b}|${phases[b].t}|${Math.floor(now / 5)}`; if (key === looked) return; looked = key; await loadCams(false); if (!cams.length) { const first = lookList === null; lookList = []; setTimeout(() => { looked = ""; if (tab === "cctv") draw(true); }, 15000); if (first) draw(true); return; } await camReady; const x = await ask("look", { base: b, t: now }); if (x.fail) return; lookList = Object.assign(x.list, { of: phases[b].t }); draw(true); }
// ── 자동 추적: 지나갔을 법한 카메라의 영상을 서버가 훑어 닮은 차를 고른다. 사람이 "이 차 맞음"을 누르면 포위망을 고치고 다음 카메라로 이어 간다
const HUE = { white: ["흰색", "#f4f4f4"], silver: ["은색·회색", "#9aa1a9"], black: ["검정", "#1d1f22"], red: ["빨강", "#d92f2f"], blue: ["파랑", "#2f62d9"], yellow: ["노랑·주황", "#eaa21f"], green: ["초록", "#2f8f4a"] };
let refPhoto = null;                                 // 이 화면에만 두는 찾는 차 사진
let track = { on: false, color: "", size: "", data: null, sent: "", text: "", photo: null, path: [] };   // path: 사람이 맞다고 한 포착 {n, t, url}
const post = (u, x) => fetch(u, { method: "POST", body: JSON.stringify(x) }).then(q => q.json());
// 볼 카메라: 지금 보거나 10분 안에 볼 곳부터, 그중 유력한 순서. 한 번 고른 곳은 시간대가 끝날 때까지 바꾸지 않는다
function trackCams() {
  const T = live.found / 1000, L = new Map((track.held || []).map(c => [c.n, c])); for (const x of lookList || []) if (cams[x.i] && !L.has(cams[x.i][0])) L.set(cams[x.i][0], { i: x.i, n: cams[x.i][0], from: T + x.from * 60, to: T + x.to * 60, p: x.p, ahead: !!x.ahead });
  const t = Date.now() / 1000, soon = c => c.from < t + 600, had = c => (track.held || []).includes(c);
  return [...L.values()].filter(c => c.n !== track.last && cams[c.i] && cams[c.i][0] === c.n && c.to > t - (rewinds(c.n) ? 840 : 0)).sort((a, b) => soon(b) - soon(a) || b.ahead - a.ahead || had(b) - had(a) || b.p - a.p).slice(0, 18);
}
async function sendTrack(fresh) {
  if (!live || !track.on || working || !lookList || lookList.of !== rootOf(phases[phases.length - 1]).t) return; if (fresh || track.of !== lookList.of) track.held = []; track.of = lookList.of; const L = track.held = trackCams(), key = JSON.stringify([L.map(c => [c.n, Math.round(c.from / 60)]), track.color, track.size]); if (key === track.sent && !fresh) return; track.sent = key;
  const x = await post("/api/track", { on: true, keep: !fresh, moved: track.moved, color: track.color, size: track.size, cams: L.map(({ i, n, from, to }) => ({ i, n, from, to })) }).catch(() => ({ fail: "서버에 연결되지 않았습니다" })); track.moved = false; if (x.fail) { track.on = false; say(x.fail, true, 0); draw(true); }
}
function stopTrack() { closeZoom(); if (track.on) post("/api/track", { on: false }).catch(() => {}); track.on = false; track.data = null; track.sent = track.text = ""; badge(); }
const badge = () => { const n = track.on && track.data ? track.data.hits.length : 0; $("nav [data-tab=cctv]").textContent = n ? `CCTV 확인 (${n})` : "CCTV 확인"; };
setInterval(async () => {
  if (!track.on || !live) return; if (follow) { lookup(); sendTrack(); } const x = await fetch("/api/track").then(q => q.json()).catch(() => null); if (!x || !track.on) return; x.hits = x.hits.filter(h => h.t > (track.after || 0)); const old = track.data ? track.data.hits.length : 0; track.data = x; badge();
  const text = trackHtml(); if (text !== track.text && tab === "cctv" && document.activeElement?.tagName !== "SELECT") { track.text = text; const el = $("#track"); if (el) el.outerHTML = text; } const sure = x.hits.find(q => q.color === track.color); if (x.hits.length && (!old || (sure && !track.shown))) { if (sure && !zoom && $("#ask").hidden && !working && !track.shown) { track.shown = true; openZoom(sure); } else if (!old) say("닮은 차를 찾았습니다. CCTV 확인 탭에서 사진을 누르면 확대됩니다.", false, 9000); }
}, 3000);
const kindText = x => x.car === "car" ? "AI: 승용차" : x.car === "big" ? "AI: 화물·버스·승합" : x.ai === "wait" ? "AI 확인 중" : x.ai === "off" ? (x.big ? "대형" : "차종 모름") : x.ai === "none" ? "AI가 차로 확인 못함" : x.big ? "대형, AI 불확실" : "AI 차종 불확실";
const wall = t => new Date(t * 1000).toTimeString().slice(0, 8);
const like = x => { const c = x.color === track.color, k = track.size && x.car ? (x.car === "big") === (track.size === "big") : null; return c ? k ? "색·차종 일치" : k === false ? "색 일치, 차종 다름" : "색 일치" : k ? "비슷한 색, 차종 일치" : "비슷한 색"; };
// 찾는 차 사진을 위에 붙여 두고, 아래에 CCTV 후보를 늘어놓아 바로 견준다
function mineHtml() {
  const p = track.path, z = p[p.length - 1], what = [track.color && HUE[track.color][0], track.size && (track.size === "big" ? "화물·버스·승합" : "승용차")].filter(Boolean).join(", ");
  return `<div class="mine">${refPhoto ? `<img src="${refPhoto}" alt="추적 중인 차 사진">` : `<em>사진 없음</em>`}<div><b>${track.on ? "추적 중인 차" : "찾는 차"}</b><small>${what || "색과 차종을 고르세요"}</small><small>${z ? `마지막 확인 ${wall(z.t)}<br>${esc(z.n)}` : refPhoto ? "아직 CCTV에서 확인한 곳이 없습니다" : `사진을 넣거나 아래 후보에서 "이 차 맞음"을 누르면 여기에 나옵니다`}</small><button data-t="photo">${refPhoto ? "사진 바꾸기" : "사진 넣기"}</button>${refPhoto ? `<button data-t="nophoto">지우기</button>` : ""}</div></div>${p.length > 1 ? `<div class="path">${p.map((q, i) => `<button data-t="use" data-i="${i}" title="${esc(q.n)}, 누르면 위 사진으로"><img src="${q.url}" alt="${esc(q.n)}">${i + 1}. ${wall(q.t).slice(0, 5)}</button>`).join("")}</div>` : ""}`;
}
function setRef(url, own) { refPhoto = url; track.own = own; if (zoom) openZoom(zoom.x); if (tab === "cctv") draw(true); }
const photoFile = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });   // 목록이 새로 그려져도 고르던 사진을 잃지 않게 화면 밖에 하나만 둔다
photoFile.onchange = () => { const f = photoFile.files[0]; photoFile.value = ""; if (f) setRef(URL.createObjectURL(f), true); };   // 사진은 이 화면에만 두고 어디에도 보내지 않는다
function trackHtml() {
  if (window.PAGES) return `<div id="track"><p class="note">자동 추적과 영상 되감기는 PC에서 실행할 때만 됩니다. 여기서는 지도를 확대하면 실시간 CCTV를 볼 수 있습니다.</p></div>`;
  if (!live) return `<div id="track"><p class="note">자동 추적은 실제 영상을 쓰므로 실제 훈련 화면에서만 됩니다.</p></div>`; const o = (L, v) => L.map(([k, n]) => `<option value="${k}"${k === v ? " selected" : ""}>${n}</option>`).join(""), d = track.data;
  let h = `<div id="track"><div class="want"><label>찾는 차 색<select data-t="color">${o([["", "고르세요"], ...Object.entries(HUE).map(([k, x]) => [k, x[0]])], track.color)}</select></label><label>차종<select data-t="size">${o([["", "모름"], ["small", "승용차"], ["big", "화물·버스·승합"]], track.size)}</select></label><button data-t="go" class="${track.on ? "" : "main"}">${track.on ? "추적 중지" : "자동 추적 시작"}</button></div>` + mineHtml();
  if (track.on) { const c = d ? d.cams : [], see = c.filter(x => x.upto), late = c.filter(x => x.todo > 2).length, bad = c.filter(x => x.bad > 1).length; h += `<p class="note">${c.length ? `카메라 ${c.length}대 중 ${see.length}대 분석, 차 ${c.reduce((a, x) => a + x.cars, 0)}대 확인. ${late ? `지난 영상 훑는 중 ${late}대. ` : ""}${bad ? `영상이 안 나오는 카메라 ${bad}대. ` : ""}${d.ai === false ? "AI 모델을 열지 못해 AI 없이 찾습니다. " : ""}${d.hits.some(x => x.dark) ? "어두워서 색이 틀릴 수 있습니다. " : ""}${d.hits.length >= 25 ? "후보가 많습니다. 차종을 고르거나 다음 카메라 결과를 함께 보세요." : ""}` : "카메라를 고르는 중입니다."}</p>`;
    if (d && d.hits.length) h += `<h3>CCTV에 잡힌 비슷한 차 ${d.hits.length}대${d.hits.length > 24 ? " (비슷한 순서로 24대 표시)" : ""}</h3>`; else if (d) h += `<p class="note">아직 비슷한 차가 없습니다. 잡히면 여기에 사진이 나옵니다.</p>`;
    h += `<div class="hits">` + (d ? d.hits.slice(0, 24) : []).map(x => `<figure><img src="/api/track/${x.id}/near" alt="후보 차량, 누르면 확대" data-t="zoom" data-id="${x.id}"><figcaption><b>${wall(x.t)}</b> ${like(x)}<small>${esc(x.n)}</small><small>${HUE[x.color][0]}, ${kindText(x)}, 화면 ${x.up ? "위" : "아래"}쪽으로 이동</small><button data-t="yes" data-id="${x.id}" class="main">이 차 맞음</button><button data-t="no" data-id="${x.id}">아님</button></figcaption></figure>`).join("") + `</div>`; }
  return h + `</div>`;
}
$("#table").addEventListener("change", e => { const k = e.target.dataset.t; if (k !== "color" && k !== "size") return; track[k] = e.target.value; e.target.blur(); if (track.on) sendTrack(true); });
$("#table").addEventListener("click", async e => {
  const b = e.target.closest("[data-t][data-id],[data-t=go],[data-t=photo],[data-t=nophoto],[data-t=use]"); if (!b) return; const k = b.dataset.t;
  if (k === "photo") return photoFile.click(); if (k === "nophoto") return setRef(null, false); if (k === "use") return setRef(track.path[+b.dataset.i].url, true); const id = +b.dataset.id, x = track.data && track.data.hits.find(q => q.id === id);
  if (k === "go") { if (track.on) stopTrack(); else { if (!track.color) return say("찾는 차의 색을 고르세요.", true); if (!lookList || !trackCams().length) return say("지금 볼 수 있는 카메라가 없습니다. 최근 포착 위치를 먼저 넣으세요.", true); track.on = true; track.last = null; track.after = 0; track.shown = false; await sendTrack(true); } return draw(true); }
  if (!x) return; if (k === "no") return dropHit(x);
  if (k === "zoom") return openZoom(x); takeHit(x);
});
// ── 확대 보기: 포착한 시각의 장면을 차를 따라가며 확대해 되풀이한다. 찾는 차 사진을 옆에 두고 비교한다
let zoom = null;                    // zoom: {x, i, on, rate, imgs, next}
function openZoom(x) {
  zoom = { x, i: 0, on: true, rate: 4, next: 0, imgs: x.ts.map((_, k) => { const m = new Image(); m.src = `/api/track/${x.id}/${k}`; return m; }) }; const el = $("#view"); el.hidden = false; $("#caption").hidden = true;
  el.innerHTML = `<header><b>${esc(x.n)}</b><span></span><button data-z="close" aria-label="닫기">×</button></header><div class="big"><canvas width="660" height="440"></canvas><div class="side"><p>찾는 차</p>${refPhoto ? `<img src="${refPhoto}" alt="찾는 차 사진">` : `<em>사진이 없습니다</em>`}<button class="file" data-z="photo">${refPhoto ? "사진 바꾸기" : "사진 넣기"}</button><p>전체 장면</p><img src="/api/track/${x.id}" alt="전체 장면"></div></div>
  <div class="ctl"><button data-z="play">멈춤</button><button data-z="-1">◀ 한 장면</button><button data-z="1">한 장면 ▶</button><button data-z="rate">느리게</button><input type="range" min="0" max="${x.ts.length - 1}" value="0" aria-label="장면"></div><div class="ctl"><button data-z="yes" class="main">이 차 맞음</button><button data-z="no">아님, 다음 후보</button><button data-z="skip">다음 후보</button>${rewinds(x.n) ? `<button data-z="cam">원본 영상 열기</button>` : ""}</div>`;
  paintZoom(); requestAnimationFrame(runZoom);
}
function closeZoom() { zoom = null; $("#view").hidden = true; }
function paintZoom() { const { x, i, imgs } = zoom, m = imgs[i], z = zoom; $("#view header span").textContent = `${wall(x.ts[i])} · ${HUE[x.color][0]} · ${kindText(track.data?.hits.find(q => q.id === x.id) || x)} · 장면 ${i + 1}/${x.ts.length}`; $("#view input[type=range]").value = i; const put = () => { if (zoom === z && z.i === i) $("#view canvas").getContext("2d").drawImage(m, 0, 0); }; if (m.complete && m.naturalWidth) put(); else m.onload = put; }
function runZoom(ts) { if (!zoom) return; if (zoom.on && ts >= zoom.next) { if (zoom.next) { zoom.i = (zoom.i + 1) % zoom.x.ts.length; paintZoom(); } zoom.next = ts + (zoom.i === zoom.x.ts.length - 1 ? 900 : 1000 / zoom.rate); } requestAnimationFrame(runZoom); }
function nextHit(x, drop) { const L = track.data ? track.data.hits : [], i = L.findIndex(q => q.id === x.id), n = L[i + 1] || (i > 0 ? L[0] : null); if (drop) dropHit(x); if (n && n.id !== x.id) openZoom(n); else { closeZoom(); say("남은 후보가 없습니다. 새 후보가 나오면 알려 드립니다."); } }
function dropHit(x) { track.data.hits = track.data.hits.filter(q => q.id !== x.id); badge(); post("/api/track", { drop: x.id }); if (tab === "cctv") draw(true); }
// 사람이 "이 차 맞음"을 누른 후보: 사진을 붙이고, 그 전 시각의 후보는 치운다
function matched(hit) {
  hit.pic?.then(url => { if (!url) return; track.path.push({ n: hit.n, t: hit.t, url }); setRef(track.own ? refPhoto : url, track.own); });
  track.last = hit.n; track.after = hit.t + 5; track.moved = true; track.shown = false; if (track.data) track.data.hits = []; badge();
}
async function takeHit(x) { const c = cams.find(q => q[0] === x.n); if (!c || working) return; closeZoom(); track.photo = x; x.pic = fetch(`/api/track/${x.id}/near`).then(r => r.ok ? r.blob() : null).then(b => b && URL.createObjectURL(b)).catch(() => null);
  // 방금 손으로 넣은 포착과 같은 카메라, 2분 안쪽이면 위치는 이미 반영돼 있으니 사진만 붙인다
  const L = phases.filter(p => p.site && p.seen != null), p = L[L.length - 1], m = p ? p.seen - (x.t * 1000 - live.found) / 60000 : -1;
  if (m > -.2 && m < 2 && Math.hypot(p.site.lat - c[1], p.site.lon - c[2]) < .003) { track.photo = null; matched(x); return say(`${wall(x.t)} ${x.n} 사진을 추적 중인 차로 넣었습니다. 위치는 이미 반영돼 있습니다.`, false, 7000); }
  spotted(c[1], c[2], x.t * 1000, c[0]); }
$("#view").addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (!b || !zoom) return; const k = b.dataset.z, z = zoom, n = z.x.ts.length;
  if (k === "close") closeZoom(); else if (k === "photo") photoFile.click(); else if (k === "play") { z.on = !z.on; b.textContent = z.on ? "멈춤" : "재생"; } else if (k === "rate") { z.rate = z.rate === 4 ? 2 : z.rate === 2 ? 8 : 4; b.textContent = z.rate === 4 ? "느리게" : z.rate === 2 ? "빠르게" : "보통"; }
  else if (k === "1" || k === "-1") { z.on = false; $("#view [data-z=play]").textContent = "재생"; z.i = (z.i + +k + n) % n; paintZoom(); } else if (k === "yes") takeHit(z.x); else if (k === "no") nextHit(z.x, true); else if (k === "skip") nextHit(z.x); else if (k === "cam") { const c = cams.find(q => q[0] === z.x.n), t = (z.x.t - live.found / 1000) / 60 - .1; closeZoom(); if (c) { map.jumpTo({ center: [c[2], c[1]], zoom: 13 }); openCam(c, true); cards.get(`${c[0]}${c[1]}`).past(t); } } });
$("#view").addEventListener("input", e => { if (!zoom) return; if (e.target.type === "range") { zoom.on = false; $("#view [data-z=play]").textContent = "재생"; zoom.i = +e.target.value; paintZoom(); } });
function camTable() { return trackHtml() + exitTable() + camList(); }
function camList() {
  lookup(); if (!lookList) return `<p class="note">확인할 CCTV를 고르는 중입니다.</p>`; if (!lookList.length) return `<p class="note">유력 경로 가까이에 확인할 CCTV가 없거나 목록을 받지 못했습니다.</p>`;
  const row = x => { const c = cams[x.i], past = x.from <= now, can = rewinds(c[0]) && x.to > now - 15, what = !past ? ["wait", "실시간으로 감시"] : x.to > now ? ["cop", can && x.from < now - 1 ? "되감기와 실시간" : "실시간"] : can ? ["cop", "되감기 가능"] : ["bad", "관제센터에 요청"]; return `<tr data-k="c${x.i}" data-t="${x.from}"><td class="due">${hm(x.from)}~${hm(x.to)}</td><td>${esc(c[0])}<small>${grid8({ lat: c[1], lon: c[2] })}</small></td><td class="t">${x.ahead ? "직진" : Math.round(x.p) + "%"}</td><td class="s ${what[0]}">${what[1]}</td></tr>`; };
  return `<p class="note">마지막 확인 위치에서 지났을 법한 순서입니다. 줄을 누르면 그 시각 영상이 열립니다. 국도는 최근 15분까지 되감을 수 있고, 그보다 오래된 영상은 도로 관리기관이나 관제센터에 요청해야 합니다.</p><table><thead><tr><th>확인할 시간대</th><th>카메라</th><th>경로 비율</th><th>볼 방법</th></tr></thead><tbody>${lookList.map(row).join("")}</tbody></table>`;
}
function askText() { const L = (lookList || []).filter(x => x.from <= now); return [`CCTV 확인 요청 ${hm(now)} 기준`, ...L.map(x => { const c = cams[x.i]; return `${hm(x.from)}~${hm(x.to)} ${c[0]} (${grid8({ lat: c[1], lon: c[2] })})`; })]; } const cards = new Map(), VIDEO_ZOOM = 12, MAXCAM = 4;
let camLoad = null; const loadCams = fresh => camLoad || (camLoad = fetchCams(fresh).finally(() => camLoad = null));   // 받는 중이면 같은 요청을 함께 기다린다
async function fetchCams(fresh) { if (!fresh && Date.now() - camAsked < 12e5) return; camAsked = Date.now(); const L = await fetch("/api/cctv" + (fresh ? "?fresh" : "")).then(r => r.json()).catch(() => []); if (L.length) { const same = cams.length === L.length && cams.every((c, i) => c[0] === L[i][0]); cams = L; if (!same) { camReady = ask("cams", L.map(c => c.slice(0, 3))); looked = ""; } map.getSource("cams").setData(FC(L.map(([n, la, lo], i) => PT(lo, la, { i, n })))); } else camAsked = Date.now() - 11e5; }
function closeCam(key) { const c = cards.get(key); if (!c) return; c.video.pause(); c.video.removeAttribute("src"); c.video.load(); c.marker.remove(); cards.delete(key); }
function openCam(c, pinned) {
  const [name, la, lo, url] = c, key = `${name}${la}`; if (cards.has(key)) { if (pinned) cards.get(key).pinned = true; return; }
  const el = document.createElement("div"); el.className = "cam"; el.innerHTML = `<video autoplay muted playsinline></video><p>영상 연결 중</p><div><b>${esc(name)}</b>${rewinds(name) ? `<button data-c="past">되감기</button>` : ""}<button data-c="spot">여기서 포착</button><button data-c="close" aria-label="닫기">×</button></div><label hidden><input type="range" min="0" value="0" step="1" aria-label="영상 시각"><button data-c="fast" type="button">1배속</button><span></span></label>`;
  const video = el.querySelector("video"), note = el.querySelector("p"); let tried = false; video.onplaying = () => note.hidden = true;
  video.onerror = async () => { if (!video.getAttribute("src")) return; note.hidden = false; note.textContent = "영상이 나오지 않습니다"; if (startAt !== null) { note.textContent = "지난 영상을 열지 못했습니다"; return; } const drop = () => { hidden.add(key); if (!cards.get(key)?.pinned) { closeCam(key); placeCams(); } }; if (tried || Date.now() - camAsked < 6e5) return drop(); tried = true; await loadCams(true); const n = cams.find(x => x[0] === name && x[1] === la); if (n && cards.has(key) && n[3] !== url) { note.textContent = "다시 연결 중"; video.src = n[3]; } else drop(); };
  const bar = el.querySelector("label"), slide = bar.querySelector("input"), when = bar.querySelector("span"); let startAt = null;   // startAt: 되감은 영상의 첫 장면 시각(벽시계, ms)
  const shown = () => startAt === null ? null : startAt + video.currentTime * 1000, tick = () => { if (startAt === null) return; when.textContent = new Date(shown()).toTimeString().slice(0, 8); if (document.activeElement !== slide) slide.value = video.currentTime; };
  video.ontimeupdate = tick; slide.oninput = () => { video.currentTime = +slide.value; tick(); }; slide.onchange = () => slide.blur();
  async function past(t) {                             // t: 보고 싶은 시각(발견 뒤 분). 없으면 처음부터
    if (!rewinds(name)) return; note.hidden = false; note.textContent = "지난 영상 받는 중"; const i = cams.findIndex(x => x[0] === name && x[1] === la), src = `/api/clip?i=${i}&n=${encodeURIComponent(name)}`, h = await fetch(src).catch(() => null); if (!cards.has(key)) return;
    const len = h && h.ok ? +h.headers.get("X-Seconds") : 0; if (len < 60) { note.textContent = "되감을 영상이 없습니다"; setTimeout(() => { if (startAt === null) note.hidden = true; }, 2500); return; }
    const end = Date.now(); startAt = end - len * 1000; slide.max = Math.floor(len); bar.hidden = false; el.querySelector("[data-c=past]").textContent = "실시간"; video.crossOrigin = "anonymous"; video.src = src; const want = t === undefined || !live ? 0 : (live.found + t * 60000 - startAt) / 1000; if (want < -60) say("그 시각 영상은 이미 지워졌습니다. 남아 있는 가장 오래된 장면부터 보여줍니다.", true);
    video.onloadedmetadata = () => { video.onloadedmetadata = null; video.currentTime = Math.max(0, Math.min(len - 15, want)); video.play().catch(() => {}); };
  }
  const nowLive = () => { startAt = null; video.playbackRate = 1; el.querySelector("[data-c=fast]").textContent = "1배속"; bar.hidden = true; el.querySelector("[data-c=past]").textContent = "되감기"; note.hidden = false; note.textContent = "영상 연결 중"; video.removeAttribute("crossorigin"); const c = cams.find(x => x[0] === name && x[1] === la); video.src = c ? c[3] : url; };
  el.onclick = e => { e.stopPropagation(); const f = e.target.closest("[data-c=fast]"); if (f) { video.playbackRate = video.playbackRate === 1 ? 4 : video.playbackRate === 4 ? 8 : 1; f.textContent = `${video.playbackRate}배속`; return; } if (e.target.closest("[data-c=past]")) { if (cards.has(key)) cards.get(key).pinned = true; return startAt === null ? past() : nowLive(); } const b = e.target.closest("[data-c]"); if (!b) return; if (b.dataset.c === "close") { hidden.add(key); return closeCam(key); } if (!working) spotted(la, lo, shown(), name); };
  for (const x of ["mousedown", "dblclick", "wheel"]) el.addEventListener(x, e => { if (x !== "wheel") e.stopPropagation(); });
  cards.set(key, { marker: new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -8] }).setLngLat([lo, la]).addTo(map), video, pinned, la, lo, past }); if (url) video.src = url; else note.textContent = "ITS 키를 넣으면 영상이 나옵니다";
}
const hidden = new Set();
function placeCams() {
  const z = map.getZoom(); if (z >= 9) loadCams(false); if (z < VIDEO_ZOOM) { hidden.clear(); for (const [k, c] of cards) if (!c.pinned || z < 9) closeCam(k); return; }
  const m = map.getCanvas(), W = m.clientWidth, H = m.clientHeight, at = (la, lo) => map.project([lo, la]), near = (a, b) => Math.abs(a.x - b.x) < 236 && Math.abs(a.y - b.y) < 196, put = [];
  const list = cams.map(c => ({ c, p: at(c[1], c[2]) })).filter(({ p }) => p.x > 130 && p.x < W - 130 && p.y > 200 && p.y < H - 10 && !(p.x < 490 && p.y > H - 250)).sort((a, b) => Math.hypot(a.p.x - W / 2, a.p.y - H / 2) - Math.hypot(b.p.x - W / 2, b.p.y - H / 2));
  for (const c of cards.values()) if (c.pinned) put.push(at(c.la, c.lo));
  const want = new Set(); for (const { c, p } of list) { if (put.length >= MAXCAM) break; const k = `${c[0]}${c[1]}`; if (hidden.has(k) || cards.get(k)?.pinned || put.some(q => near(p, q))) continue; put.push(p); want.add(k); }
  for (const [k, c] of cards) if (!c.pinned && !want.has(k)) closeCam(k); for (const { c } of list) if (want.has(`${c[0]}${c[1]}`)) openCam(c, false);
}
// 포착 확인: 그 시각부터 지금까지 갈 수 있는 지역을 먼저 보여주고, 영상에서 본 진행 방향을 고르면 포위망을 고친다
let preview = null;
async function spotted(lat, lon, at, name) {
  if (replay) return say("다시 보기에서는 바꿀 수 없습니다.", true); if (!phases.length) return say("먼저 상황을 입력해 포위망을 계산하세요.", true); if (picking) unpick(); stop();
  if (live) return sightAt({ lat, lon }, at ? Math.max(0, (Date.now() - at) / 60000) : lagOf(), name); return confirmSight({ lat, lon }, 0, name);
}
async function confirmSight(at, lag, name) {
  const t = live ? clock() : Math.max(1, now), b = live ? phases.length - 1 : phases.indexOf(phaseAt(t)); if (live) { follow = true; liveUI(); }
  busy("이동 가능 지역 계산 중"); const x = await ask("reach", { base: b, t, lat: at.lat, lon: at.lon, lag, name }); busy(""); if (x.fail) return say(x.why, true, 0);
  const g = contour(Float32Array.from(x.grid, v => -v), -Math.max(t, t - lag + 1)), box = new maplibregl.LngLatBounds([at.lon, at.lat], [at.lon, at.lat]); g.coordinates.forEach(p => p[0].forEach(q => box.extend(q)));
  preview = { reach: F(g, { n: `${Math.max(1, Math.round(lag))}분 동안 갈 수 있는 곳` }), foe: FC([PT(at.lon, at.lat, { n: `포착 ${hm(t - lag)}` })]) }; draw(true); map.fitBounds(box, { padding: { top: 170, right: 60, bottom: 60, left: innerWidth > 1100 ? 260 : 60 }, maxZoom: 11.8, pitch: 0, duration: 1200 });
  const hit = track.photo && track.photo.n === name ? track.photo : null; track.photo = null; let known = null; try { known = hit && JSON.parse(localStorage.getItem("dir2:" + name)); } catch { /* 저장된 방향 없음 */ }
  if (typeof known === "number") { const go = hit.up ? known : known + Math.PI; x.ways.sort((a, b) => Math.cos(b.head - go) - Math.cos(a.head - go)); if (Math.cos(x.ways[0].head - go) > .5) x.ways[0].same = true; }
  $("#caption").hidden = true; const el = $("#ask"); el.hidden = false;
  el.innerHTML = `<p><b>${hm(t - lag)}${name ? ` ${esc(name)}` : ""}</b>${lag >= 1 ? `에서 포착. 지금까지 ${Math.round(lag)}분 동안 최대 ${Math.max(1, Math.round(x.km))}km 이동할 수 있습니다.` : "에서 방금 포착했습니다."}</p>${hit ? `<img src="/api/track/${hit.id}" alt="찾은 차량"><p>차가 화면 ${hit.up ? "위" : "아래"}쪽으로 갔습니다. 사진 속 화살표 옆 지명이 들어 있는 쪽을 고르고, 없으면 "모름"을 누르세요.</p>` : "<p>어느 쪽으로 갔나요?</p>"}<div>${x.ways.map((w, i) => `<button class="main" data-w="${i}">${esc(w.text)}${w.same ? " (지난번과 같음)" : ""}</button>`).join("")}<button data-w="none">모름</button><button data-w="cancel">취소</button></div>`;
  el.onclick = async e => { const q = e.target.closest("[data-w]"); if (!q || working) return; endAsk(); if (q.dataset.w === "cancel") return; const w = x.ways[+q.dataset.w] || (x.ways[0] && x.ways[0].k !== null ? { ...x.ways[0], head: null } : null), way = w && { k: w.k, f: w.f, head: w.head, text: w.head === null ? null : w.text }; if (hit) { matched(hit); if (w && w.head !== null) try { localStorage.setItem("dir2:" + name, JSON.stringify(hit.up ? w.head : w.head + Math.PI)); } catch { /* 저장 못 해도 진행 */ } }
    if (live) return command("sight", at, lag + (clock() - t), way); const y = await act("sight", t, at.lat, at.lon, lag, undefined, way); if (y) { now = y.t; draw(true); fit(y); say(told(y), y.leaky, 12000); } };
}
function endAsk() { preview = null; $("#ask").hidden = true; draw(true); }
function netMap(on) { for (const l of ["sat", "shade", "road1", "road2", "names"]) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); map.setTerrain(on ? { source: "dem", exaggeration: 1.3 } : null); map.setLayoutProperty("ownroads", "visibility", on ? "none" : "visible"); }
$("#nomap").onchange = e => netMap(!e.target.checked);

const first = () => base.partial && !base.partial.fresh ? `지금 팀으로는 도주자를 앞지를 수 없습니다. 유력한 길목 ${base.need}곳 쪽으로 미리 보내고 CCTV 포착을 기다립니다.` : base.partial ? `지금 팀으로 완전 포위는 어렵습니다(약 ${base.partial.need}팀 필요). 유력 경로 ${base.need}곳부터 막습니다.` : `완전 포위에 ${base.need}팀이 필요합니다.${base.posts.some(q => q.extra) ? ` 남는 ${base.posts.filter(q => q.extra).length}팀은 안쪽 유력 길목으로 보냅니다.` : ""} 발견 60분 뒤까지 도주자가 갈 수 있는 범위 바깥을 막습니다.`;
function pick(kind, text) { stop(); picking = kind; map.getCanvas().style.cursor = "crosshair"; $("#cctv").classList.toggle("on", kind === "cctv"); say(text, false, 0); }
function unpick() { picking = null; map.getCanvas().style.cursor = ""; $("#cctv").classList.remove("on"); $("#caption").hidden = true; }
// 포착 시각: 비우면 지금. 과거 영상에서 찾았으면 그 영상의 시각을 적는다
const lagOf = () => { const v = $("#lag").value; if (!v) return 0; const d = new Date(), [h, m] = v.split(":").map(Number), x = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 - h * 60 - m; return (x + 1440) % 1440; };
function sightAt(at, lag, name) {
  const t = clock() - lag, last = Math.max(...phases.filter(p => p.site).map(p => p.seen ?? -live.start.gap));
  if (lag > 180) return say("포착 시각이 3시간보다 오래됐거나 지금보다 뒤입니다. 시각을 확인하세요.", true, 9000);
  if (t < last - .01) return say(`${hm(last)}에 확인한 더 최근 위치가 있어 포위망을 바꾸지 않았습니다. 그 뒤 시각의 영상을 확인하세요.`, true, 9000);
  $("#lag").value = ""; return confirmSight(at, lag, name);
}
$("#cctv").onclick = async () => { if (picking) return unpick(); const c = $("#coord").value.trim(); if (live && c) { const at = place(c); if (!at) return say("포착 위치 좌표를 읽을 수 없습니다. 지도에서 고르려면 비워 두세요.", true); $("#coord").value = ""; return sightAt(at, lagOf()); } pick("cctv", live ? `${$("#lag").value || "방금"} 포착한 위치를 지도에서 클릭하세요` : `${hm(now)} 기준. 포착한 위치를 지도에서 클릭하세요`); };
map.on("click", async e => { if (!picking) return; const k = picking; unpick(); const { lng, lat } = e.lngLat; if (typeof k === "number") return edit(k, lat, lng); if (k === "site") return draft.sim ? beginSim({ ...draft.o, lat, lon: lng }, draft.found) : begin({ lat, lon: lng }); return spotted(lat, lng); });
$("#step").onclick = async () => { if (live) return command("advance"); stop(); const r = await act("advance", Math.max(1, now)); if (r) { now = r.t; draw(true); fit(r); say(told(r)); } };
addEventListener("keydown", e => { if (e.key === "Escape") { if (zoom) closeZoom(); if (!$("#ask").hidden) endAsk(); if (picking) unpick(); $("#setup").hidden = $("#past").hidden = $("#done").hidden = true; } });
$("#time").oninput = e => { stop(); now = live ? Math.min(+e.target.value, clock()) : +e.target.value; if (live) { follow = false; liveUI(); draw(true); } else draw(); };
setInterval(() => { if (!live || !follow || working || !phases.length) return; now = clock(); if (now > end - 5) { end = Math.ceil((now + 60) / 10) * 10; marks(); } draw(); }, 2000);

// ── 시뮬레이션: 시계가 실제 시간과 따로 움직인다. 가상 도주 차량이 달리고, 지나간 CCTV에서 발견되면 포위망을 고친다. 아무것도 저장하지 않는다
const FAKE = { teams: 90, prep: 15, pprep: 4, cops: 4 };
let last = 0, hold = 0, shown = new Set(), sim = null;   // sim: {run, over, base}
const playText = () => { $("#play").textContent = replay ? (playing ? "일시정지" : "재생") : live ? "지금 시각으로" : playing ? "일시정지" : sim ? (sim.over ? "다시 보기" : "재생") : "시뮬레이션 시작"; $("#again").hidden = !sim || !sim.over; };
function stop() { playing = false; playText(); }
function endSim() { sim = null; for (const x of ["fugitive", "trail"]) map.getSource(x).setData(FC([])); }
async function beginSim(o, found) {
  stop(); busy("교통 자료 확인 중"); await loadTraffic(false); if (latest && latest.s.length) await useTraffic(latest); stopTrack(); live = null; sim = null; const f = new Date(found);
  if (!await start({ ...o, issued: 0 }, f.getHours() * 60 + f.getMinutes())) { liveUI(); return; }
  busy("가상 도주 차량을 정하는 중"); await loadCams(false); await camReady; const run = await ask("runaway", { seed: Math.floor(Math.random() * 1e6) }); busy(""); if (run.fail) { liveUI(); return say(run.why, true, 0); }
  sim = { run, over: null, o, found }; end = Math.max(60, Math.ceil(run.end / 10) * 10 + 5); now = 0; shown.clear(); marks(); liveUI(); draw(true); play();
}
function play() { if (now >= end - .01 || (sim && sim.over && now >= sim.over.t - .01)) now = 0; if (sim) { if (!now) shown.clear(); sim.over = null; draw(true); } playing = true; playText(); last = performance.now(); hold = 0; requestAnimationFrame(tick); }
$("#again").onclick = () => beginSim(sim.o, sim.found);
$("#play").onclick = () => { if (replay) return playing ? stop() : play(); if (live) return goLive(); if (playing) return stop(); $("#setup").hidden = true; if (sim) return play(); const [, lat, lon] = SITES[0]; return beginSim({ lat, lon, gap: 10, inner: 20, fug: 1.1, arm: .85, move: 2, ...FAKE }, Date.now()); };
$("#preview").onclick = () => { if (live) return beginSim({ ...live.start }, live.found); };
$("#leave").onclick = () => location.reload();
$("#truth").onchange = () => draw(true);
// 가상 차량이 막힌 길목에 닿는 시각. 그 시각에 유효한 명령으로만 판단한다
function fate() {
  for (const [k, t] of sim.run.edges) { if (t > now) return null; const p = phaseAt(Math.max(0, t)), q = [...p.posts, ...(t < p.releaseAt ? p.wait : [])].find(q => q.k === k && Math.min(q.arrive ?? Infinity, q.cop ? q.cop.arrive : Infinity) <= t); if (q) return { t: Math.max(0, t), q }; }
  return now >= sim.run.end ? { t: sim.run.end } : null;
}
function simPos(t) { const P = sim.run.pts; let i = 0; while (i + 1 < P.length && P[i + 1][2] <= t) i++; const a = P[i], b = P[i + 1]; if (!b) return { xy: a.slice(0, 2), i }; const f = Math.max(0, Math.min(1, (t - a[2]) / (b[2] - a[2] || 1))); return { xy: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], i }; }
function drawSim() { if (!sim) return; const on = $("#truth").checked || sim.over, x = simPos(sim.over ? Math.min(now, sim.over.t) : now); map.getSource("fugitive").setData(FC(on ? [PT(...x.xy, { n: "가상 도주 차량" })] : [])); map.getSource("trail").setData(FC(on && x.i ? [F({ type: "LineString", coordinates: [...sim.run.pts.slice(0, x.i + 1).map(p => p.slice(0, 2)), x.xy] })] : [])); }
// 지나간 CCTV 가운데 가장 최근 것. 앞선 확인보다 15분 넘게 지난 뒤의 것만 알린다
function sighting() {
  const lag = $("#auto").value; if (lag === "off" || sim.over || phaseAt(now) !== phases[phases.length - 1]) return null; const seen = Math.max(...phases.map(p => p.seen ?? 0));
  return [...sim.run.cams].reverse().find(c => c.t <= now - lag && c.t >= seen + 15) || null;
}
const story = () => [[0, () => first()], [phases[0].posts.find(p => p.depart !== null)?.depart ?? 15, () => base.police.length ? `군이 출발합니다. 그동안 경찰이 역·터미널·항구 ${base.hubs.length}곳과 가까운 길목을 막습니다.` : "군이 출발합니다."],
  [60, () => { const l = base.posts.filter(p => p.extra ? false : p.arrive === null || p.arrive > p.due).length; return phases.length > 1 ? "처음 명령의 배치 시한입니다." : l ? `배치 시한입니다. ${base.need}곳 중 ${l}곳에 군이 제시간에 못 왔습니다.` : `배치 시한입니다. ${base.need}곳을 모두 막았습니다.`; }]];
async function tick(ts) {
  if (!playing || !(sim || replay)) return; const dt = Math.max(0, Math.min(.25, (ts - last) / 1000)); last = ts;
  if (hold > 0) hold -= dt; else {
    const n = Math.min(end, now + dt * $("#speed").value / 60), next = phases.find((p, i) => i && p.t > now + 1e-6 && p.t <= n);
    if (next) { now = next.t; draw(true); if (!next.placed) fit(next, 1800); say(recap(next), false, 9000); hold = $("#speed").value > 10 ? (next.placed ? 1.5 : 3.5) : 0; return requestAnimationFrame(tick); }   // 다시 볼 때는 명령이 바뀐 때마다 잠시 멈춘다
    if (replay) { now = n; draw(); if (now >= end - .01) { stop(); return say("여기까지가 기록입니다."); } return requestAnimationFrame(tick); }
    const ev = story().find(([t], i) => !shown.has(i) && t <= n && t >= now - .5);
    if (ev) { const i = story().findIndex(x => x[0] === ev[0]); shown.add(i); now = Math.max(now, ev[0]); const m = ev[1](); say(m, /못/.test(m), 7000); hold = $("#speed").value > 10 ? 2.5 : 0; } else now = n;
    const f = fate(); if (f) { sim.over = f; now = Math.max(now, f.t); stop(); draw(true); const q = f.q; return say(q ? `${hm(f.t)} ${q.town} ${q.road}에서 가상 도주 차량을 막았습니다. ${q.team !== null && q.arrive <= f.t ? unitName(phaseAt(f.t).teams[q.team].id) : `경찰 ${q.cop.id}`}이 먼저 와 있었습니다.` : `${hm(f.t)} 가상 도주 차량이 막히지 않고 빠져나갔습니다.`, !q, 0); }
    const c = sighting(); if (c) { const mine = sim, r = await act("sight", now, c.lat, c.lon, now - c.t, undefined, c.way); if (sim !== mine) return; if (r) { now = r.t; r.cam = c.name; draw(true); fit(r, 1800); say(`${hm(c.t)} ${c.name} 영상에서 발견${c.way ? `, ${c.way.text.split(" ·")[0]}으로 이동` : ""}. ${told(r)}`, r.leaky, 9000); hold = $("#speed").value > 10 ? 4 : 0; } else { stop(); return; } last = performance.now(); }
    draw();
  }
  requestAnimationFrame(tick);
}
// ── 예상 위치: 지금, 10분 뒤, 30분 뒤
let fore = null, foreKey = "";
async function forecast(p, p0) {
  const b = phases.indexOf(p0), t = Math.floor(now), key = [b, p0.t, phases.length, t, live && follow].join(); if (key === foreKey || working) return; foreKey = key;
  const wall = p.posts.map(q => [q.k, Math.min(q.arrive ?? Infinity, q.cop ? q.cop.arrive : Infinity)]).filter(x => isFinite(x[1])), x = await ask("predict", { base: b, at: [t, t + 10, t + 30], wall }); if (x.fail || foreKey !== key || phases[b] !== p0) return; fore = x.list; draw(true);
}
function foreTable() {
  if (!fore || (sim && sim.over)) return ""; const s = sim && $("#truth").checked ? simPos(now).xy : null, off = s && fore[0].top[0] ? Math.min(...fore[0].top.map(q => Math.hypot(q.lat - s[1], (q.lon - s[0]) * .82) * 111)) : null;
  return `<div class="top fore"><h2>예상 위치 <small>멈추지 않고 달린다고 본 계산</small></h2>` + fore.map((x, i) => `<div data-g="${i}"><b>${["지금", "10분 뒤", "30분 뒤"][i]}</b><span>${x.top.length ? x.top.slice(0, 2).map(q => `${esc(q.town)} ${esc(q.road)} ${q.dir}쪽 <em>${Math.round(q.p)}%</em>`).join("<br>") : "범위를 벗어남. 새 포착이 필요합니다"}</span></div>`).join("") + (off === null ? "" : `<p>가상 차량은 표시한 예상 지점에서 ${off < 1 ? "1km 안" : `${Math.round(off)}km`} 떨어져 있습니다.</p>`) + `</div>`;
}

(async () => {
  busy("도로망을 읽는 중"); const load = n => fetch("/api/load/" + n).then(r => r.json()).catch(() => null); revision = await fetch("/api/rev").then(q => q.json()).catch(() => "0"); const [r, ros, x] = await Promise.all([ask("init"), load("roster"), load("session"), mapReady]); if (r.fail) return busy(r.why); addLayers(r.roads);
  if (ros) { $("#units").value = ros.units; $("#police").value = ros.police; $("#nomap").checked = ros.nomap; if (ros.move) $("#move").value = ros.move; if (ros.nomap) netMap(false); } setInterval(() => loadTraffic(false), 20000); liveUI();
  if (x) { if (await resume(x) === true) say("진행 중이던 훈련을 이어서 표시합니다.", false, 8000); return; }
  busy(""); await loadTraffic(false); $("#clock b").textContent = hhmm(new Date()); openSetup();
})();
