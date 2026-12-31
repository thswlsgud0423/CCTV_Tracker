// GitHub Pages 판: 파이썬 서버가 하던 일 가운데 브라우저가 할 수 있는 것을 대신한다. 기록과 키는 이 기기의 브라우저에만 둔다
window.PAGES = true;
(() => {
  const real = window.fetch.bind(window), BOX = [34.1, 125.8, 37.25, 129.65], KEY = "cordon-its-key";
  const db = new Promise((ok, no) => { const q = indexedDB.open("cordon", 1); q.onupgradeneeded = () => q.result.createObjectStore("kv"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const kv = async (mode, f) => { const s = (await db).transaction("kv", mode); const q = f(s.objectStore("kv")); return new Promise((ok, no) => { s.oncomplete = () => ok(q.result); s.onerror = s.onabort = () => no(s.error); }); };
  const get = k => kv("readonly", s => s.get(k)), put = (k, v) => kv("readwrite", s => s.put(v, k)), del = k => kv("readwrite", s => s.delete(k));
  const reply = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "Content-Type": "application/json" } });
  let fixed = null, sample = null, list = null, at = 0, told = false;
  const names = () => fixed || (fixed = real("data/cams.json").then(r => r.json()).then(L => L.map(c => [...c, ""])));
  // 전용 링크(#k=...)로 열면 암호화된 키를 풀어 이 기기에 저장하고 주소창에서 지운다. # 뒤는 어느 서버로도 전송되지 않는다
  const bytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  const opened = (async () => {
    const k = /^#k=([\w-]{43})$/.exec(location.hash); if (!k) return; history.replaceState(null, "", location.pathname);
    try { const x = await real("data/key.json", { cache: "no-store" }).then(q => q.json()), raw = bytes(k[1].replace(/-/g, "+").replace(/_/g, "/") + "="); const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); localStorage.setItem(KEY, new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(x.iv) }, key, bytes(x.ct)))); }
    catch { setTimeout(() => say("링크가 맞지 않아 CCTV 키를 풀지 못했습니다.", true, 0), 4000); }
  })();
  async function cctv(fresh) {                         // 영상 주소는 키가 있어야 나온다. 어디를 찾는지 드러나지 않게 늘 지역 전체를 요청한다
    await opened; const key = localStorage.getItem(KEY); if (!key) return names();
    if (list && Date.now() - at < (fresh ? 6e4 : 12e5)) return list; at = Date.now();
    try {
      const out = new Map(); for (const type of ["ex", "its"]) { const q = new URLSearchParams({ apiKey: key, type, cctvType: 4, minX: BOX[1], maxX: BOX[3], minY: BOX[0], maxY: BOX[2], getType: "json" }), r = await real("https://openapi.its.go.kr:9443/cctvInfo?" + q, { referrerPolicy: "no-referrer", credentials: "omit" }).then(x => x.json());
        for (const c of [].concat((r.response || {}).data || [])) if (String(c.cctvurl).startsWith("https://")) out.set(c.cctvname + c.coordx + c.coordy, [String(c.cctvname), +c.coordy, +c.coordx, c.cctvurl]); }
      if (!out.size) throw 0; return list = [...out.values()];
    } catch { if (!told) { told = true; say("ITS에서 CCTV 영상 주소를 받지 못했습니다. 키를 확인하세요.", true, 0); } return list || names(); }
  }
  async function api(path, o) {
    const [, , a, b] = path.split("?")[0].split("/");
    if (a === "traffic") { const s = await (sample ||= real("data/traffic_sample.json").then(r => r.json())); return reply({ ...s, live: false, note: "저장된 교통 자료 사용 중" }); }
    if (a === "rev") return reply(String(await get("rev") || 0));
    if (a === "load") return reply(await get(b) ?? null);
    if (a === "save") { if (b === "session") { const v = String(await get("rev") || 0); if ((o.headers || {})["X-Rev"] !== v) return reply({}, 409); await put("rev", String(Date.now())); } await put(b, JSON.parse(o.body)); return reply({ rev: String(await get("rev") || 0) }); }
    if (a === "keep") { const x = await get("session"); if (!x) return reply({}, 500); let n = Date.now(); for (const k of await kv("readonly", s => s.getAllKeys())) if (String(k).startsWith("done-") && (await get(k)).id === x.id) n = k.slice(5); await put("done-" + n, x); await put("roads-" + n, await get("traffic") ?? null); return reply({}); }
    if (a === "finish") { await del("session"); await del("traffic"); await del("rev"); return reply({}); }
    if (a === "records") { const L = []; for (const k of await kv("readonly", s => s.getAllKeys())) if (String(k).startsWith("done-")) { const x = await get(k); L.push({ id: k.slice(5), found: x.found, done: +k.slice(5), seen: x.events.filter(e => e.cmd === "sight").length, placed: x.events.filter(e => e.cmd === "place").length, reports: x.log.length }); } return reply(L.sort((p, q) => q.done - p.done)); }
    if (a === "record") return reply(await get((path.endsWith("/session") ? "done-" : "roads-") + b) ?? null);
    if (a === "cctv") return reply(await cctv(path.endsWith("?fresh")));
    if (a === "track") return reply({ fail: "자동 추적은 PC에서 실행할 때만 됩니다." });
    return reply({}, 404);
  }
  fixed = names();
  window.fetch = (u, o = {}) => typeof u === "string" && u.startsWith("/api/") ? api(u, o) : real(u, o);
  addEventListener("DOMContentLoaded", () => {
    const b = Object.assign(document.createElement("button"), { textContent: "ITS 키" }), d = document.createElement("dialog"); document.querySelector("header").append(b); document.body.append(d);
    d.style.cssText = "background:var(--bar);color:var(--text);border:1px solid var(--edge);max-width:340px;padding:16px";
    d.innerHTML = `<form method="dialog"><p style="margin:0 0 10px">실시간 CCTV를 보려면 ITS 인증키가 필요합니다. 키는 이 기기의 브라우저에만 저장되고 ITS에만 보냅니다.</p><input type="password" autocomplete="off" aria-label="ITS 인증키" style="width:100%"><p style="display:flex;gap:8px;margin:12px 0 0"><button value="save" class="main">저장</button><button value="clear">키 지우기</button><button value="">닫기</button></p></form>`;
    const i = d.querySelector("input"); b.onclick = () => { i.value = ""; d.returnValue = ""; d.showModal(); };
    d.onclose = () => { const v = i.value.trim(); i.value = ""; if (d.returnValue === "save" && v) localStorage.setItem(KEY, v); else if (d.returnValue === "clear") localStorage.removeItem(KEY); else return; location.reload(); };
  });
})();
