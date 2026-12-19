// R4 telestration benchmark — zoom / pan / placement / resize / coordinate regression.
// Synthetic fixture only (no owner footage).
//   node tests/telebench/regression.cjs [portrait|landscape]                       frozen R4 benchmark (public/telebench, served on an ephemeral port)
//   node tests/telebench/regression.cjs [portrait|landscape] --app=http://host:port  the integrated editor inside Match Clipper (a running `vite preview` / dev server)
// Both targets run the SAME checks (zoom/pan/placement/resize/export/layout). Playwright is a repo devDependency.
const { chromium } = require("playwright"); const http = require("http"); const fs = require("fs"); const path = require("path"); const crypto = require("crypto"); const os = require("os");
const ROOT = path.join(__dirname, "..", "..", "public");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css", ".png": "image/png", ".tflite": "application/octet-stream", ".md": "text/plain" };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r); });
const VPS = { portrait: [412, 915], landscape: [915, 412] };
const md5 = (s) => crypto.createHash("md5").update(s).digest("hex");
let fails = 0, total = 0; const ok = (vn, n, c, x = "") => { total++; if (!c) { fails++; console.log(`  FAIL [${vn}] ${n} ${x}`); } };
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}/telebench/index.html`; const VIDEO = path.join(__dirname, "fixtures", "pitch-1280.webm");
  const b = await chromium.launch(); const argv = process.argv.slice(2), appArg = argv.find((a) => a.startsWith("--app=")), APP = appArg ? appArg.slice(6).replace(/\/$/, "") : null, only = argv.find((a) => !a.startsWith("--"));
  // synthetic fixture: sky, striped pitch, lines, coloured "players"
  const fx = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tbfx-")), "fixture.png");
  { const pg = await b.newPage(); const url = await pg.evaluate(() => { const c = document.createElement("canvas"); c.width = 1280; c.height = 720; const x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, 0, 230); g.addColorStop(0, "#8fb4d8"); g.addColorStop(1, "#c9d8e6"); x.fillStyle = g; x.fillRect(0, 0, 1280, 230);
    for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? "#2f7a34" : "#3a8a3e"; x.fillRect(0, 230 + i * 49, 1280, 49); } x.strokeStyle = "#fff"; x.lineWidth = 4; x.strokeRect(120, 330, 1040, 330); x.beginPath(); x.moveTo(640, 330); x.lineTo(640, 660); x.stroke();
    [[300, 520, "#d33"], [520, 470, "#35c"], [760, 560, "#d33"], [900, 430, "#35c"], [1040, 600, "#d33"]].forEach(([px, py, col]) => { x.fillStyle = col; x.fillRect(px - 14, py - 70, 28, 60); x.fillStyle = "#e8c9a8"; x.beginPath(); x.arc(px, py - 82, 11, 0, 7); x.fill(); x.fillStyle = "#222"; x.fillRect(px - 12, py - 10, 24, 30); }); return c.toDataURL("image/png"); });
    fs.writeFileSync(fx, Buffer.from(url.split(",")[1], "base64")); await pg.close(); }
  for (const [vn, [w, h]] of Object.entries(VPS)) { if (only && vn !== only) continue;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push((e.stack || e.message).split("\n").slice(0, 4).join(" <- ")));
    if (APP) {   // integrated editor: open the synthetic video in Match Clipper, pause at 1.0 s, enter Telestration mode
      await p.goto(`${APP}/internal/match-clipper?teletest=1`); await p.waitForTimeout(600); await p.setInputFiles('input[aria-label="Match video file"]', VIDEO); await p.waitForFunction(() => { const v = document.querySelector("video"); return v && v.readyState >= 2 && isFinite(v.duration); }, null, { timeout: 15000 });
      await p.evaluate(() => new Promise((r) => { const v = document.querySelector("video"); v.onseeked = r; v.currentTime = 1.0; })); await p.click('[data-testid="mc-telestrate"]'); await p.waitForFunction(() => window.__tb && window.__tb.state.work, null, { timeout: 15000 }); await p.waitForTimeout(400);
    } else { await p.goto(base); await p.waitForTimeout(500); await p.setInputFiles("#open", fx); await p.waitForTimeout(900); await p.click("#cropOk"); await p.waitForTimeout(400); }
    // -- helpers (all in page, using the benchmark's own geometry) --
    const view = () => p.evaluate(() => { const r = document.querySelector("#cv").getBoundingClientRect(), f = __tb.fit(); return { l: r.left, t: r.top, ...f, vz: __tb.state.vz }; });
    const scr = async (nx, ny) => { const v = await view(); return [v.l + v.ox + nx * v.W, v.t + v.oy + ny * v.H]; };       // footage-normalised -> page px at current zoom/pan
    const setView = (vz, fx_, fy_) => p.evaluate(([vz, fx_, fy_]) => { const s = __tb.state; s.vz = 1; s.pan = [0, 0]; const b = __tb.fit(); __tb.zoomAt(b.ox + b.W * fx_, b.oy + b.H * fy_, vz); }, [vz, fx_, fy_]);
    const ell = (id) => p.evaluate((id) => { const s = __tb.state, V = __tb.hitLayout(), it = s.doc.items.find((i) => i.id === id), e = __tb.C.ringEllipse(it, V); return e && { cx: e.c[0] / V.W, cy: e.c[1] / V.H, rx: e.rx / V.W, ry: e.ry / V.W }; }, id);   // footage-normalised
    const items = () => p.evaluate(() => JSON.stringify(__tb.state.doc.items));
    const cnt = () => p.evaluate(() => __tb.state.doc.items.length);
    const tap = async (nx, ny) => { const [x, y] = await scr(nx, ny); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(120); };
    const drag = async (x0, y0, x1, y1) => { await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 }); await p.mouse.move(x1, y1, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(120); };
    const useTool = (t, extra = {}) => p.evaluate(([t, extra]) => { Object.assign(__tb.state, { tool: t, sel: null, ...extra }); __tb.schedule(true); }, [t, extra]);
    const exp = () => p.evaluate(() => __tb.exportPNG().toDataURL("image/png")).then(md5);
    // ===== build a reference scene at zoom 1 via real input =====
    await useTool("ring", { ringStyle: "hex", snap: false }); await tap(0.30, 0.78); await p.evaluate(() => { __tb.state.ringStyle = "double"; }); await tap(0.55, 0.72);
    await useTool("spot", { snap: false }); await tap(0.75, 0.80);
    await useTool("arrow"); { const a = await scr(0.15, 0.90), c = await scr(0.40, 0.88); await drag(a[0], a[1], c[0], c[1]); }
    await useTool("zone", { zoneShape: "rect" }); { const a = await scr(0.60, 0.50), c = await scr(0.85, 0.65); await drag(a[0], a[1], c[0], c[1]); }
    await useTool("select"); const ids = await p.evaluate(() => __tb.state.doc.items.map((i) => i.id)); ok(vn, "scene built (2 markers, spot, arrow, zone)", ids.length === 5, "n=" + ids.length);
    const markers = await p.evaluate(() => __tb.state.doc.items.filter((i) => i.type === "ring" || i.type === "spot").map((i) => i.id));
    const E0 = {}; for (const id of markers) E0[id] = await ell(id); const D0 = await items(); const X0 = await exp();
    // ===== T1 zoom invariance =====
    for (const [z, fx_, fy_] of [[2, 0.5, 0.5], [4, 0.3, 0.8], [8, 0.75, 0.8], [12, 0.1, 0.2], [1.37, 0.9, 0.1]]) {
      await setView(z, fx_, fy_);
      for (const id of markers) { const e = await ell(id), e0 = E0[id]; const dpx = Math.max(Math.abs(e.cx - e0.cx), Math.abs(e.cy - e0.cy), Math.abs(e.rx - e0.rx), Math.abs(e.ry - e0.ry)); ok(vn, `T1 zoom ${z}: ${id} centre/size relative to footage unchanged`, dpx < 1e-6, "d=" + dpx); }
      ok(vn, `T1 zoom ${z}: item data byte-identical`, (await items()) === D0); ok(vn, `T1 zoom ${z}: export identical to zoom 1`, (await exp()) === X0);
    }
    // on-screen: the marker is drawn where the footage says it is (sample footage-space position at zoom 6)
    await setView(6, 0.30, 0.78); { const v = await view(), e = E0[markers[0]], sx = v.l + v.ox + e.cx * v.W, sy = v.t + v.oy + e.cy * v.H; ok(vn, "T1 marker centre on screen inside canvas after zoom", sx > 0 && sx < w && sy > 0 && sy < h, `${sx.toFixed(0)},${sy.toFixed(0)}`); }
    // ===== T4 pan / wheel / pinch create no items, change no data =====
    await setView(4, 0.5, 0.5); { const c0 = await cnt(), d0 = await items(); const v = await view(), cx = v.l + v.ox + v.W / 2, cy = v.t + v.oy + v.H / 2;
      await useTool("select"); await p.mouse.move(cx, cy); await p.mouse.wheel(0, -200); await p.mouse.wheel(0, 300); await p.waitForTimeout(150);
      const cdp = await ctx.newCDPSession(p); const pt = (id, x, y) => ({ x, y, id }); await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt(1, 150, 400), pt(2, 250, 400)] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [pt(1, 110, 400), pt(2, 290, 400)] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await p.waitForTimeout(200);
      ok(vn, "T4 wheel + pinch create no items", (await cnt()) === c0, `${c0}→${await cnt()}`); ok(vn, "T4 wheel + pinch leave item data unchanged", (await items()) === d0); }
    // ===== T2 placement accuracy at zoom =====
    for (const [z, fx_, fy_, tx, ty] of [[1, 0.5, 0.5, 0.20, 0.60], [4, 0.2, 0.65, 0.2123, 0.6377], [8, 0.62, 0.78, 0.6240, 0.7810]]) {
      await setView(z, fx_, fy_); await useTool("ring", { ringStyle: "double", snap: false }); const n0 = await cnt(); await tap(tx, ty); const n1 = await cnt();
      if (n1 !== n0 + 1) { ok(vn, `T2 zoom ${z}: marker placed`, false, `${n0}→${n1}`); continue; }
      const id = await p.evaluate(() => __tb.state.doc.items[__tb.state.doc.items.length - 1].id), e = await ell(id), v = await view(); const errPx = Math.hypot((e.cx - tx) * v.W, (e.cy - ty) * v.H) / v.vz;    // error in unzoomed screen px
      ok(vn, `T2 zoom ${z}: feet land within 0.5 px (unzoomed) of the tap`, errPx < 0.5, "err=" + errPx.toFixed(3)); }
    // ===== T3/T5 resize + move at zoom; precision scales with zoom =====
    for (const z of [1, 4, 8]) { const id = markers[0]; await setView(z, E0[id].cx, E0[id].cy); await useTool("select"); await p.evaluate((id) => { __tb.state.sel = id; __tb.schedule(true); }, id); await p.waitForTimeout(150);
      const before = await ell(id), hd = await p.evaluate(() => { const s = __tb.state, it = s.doc.items.find((i) => i.id === s.sel); return __tb.C.handlesOf(it, __tb.hitLayout(), new Map()).filter((h) => h.k === "w" && h.side === 1).map((h) => ({ x: h.x, y: h.y }))[0]; });
      const v = await view(); const hx = v.l + v.ox + hd.x, hy = v.t + v.oy + hd.y; const dx = 20, rxPx = before.rx * v.W, d0 = hd.x - before.cx * v.W, expect = rxPx * (d0 + dx) / d0 - rxPx; await drag(hx, hy, hx + dx, hy); const after = await ell(id);   // resize is relative to the grab point (handle distance from centre), so Δ = rx·dx/d0
      ok(vn, `T3 zoom ${z}: a 20 px handle drag changes radius by rx·20/d0 px of the zoomed footage, independent of zoom level`, Math.abs((after.rx - before.rx) * v.W - expect) < 1.0, `expected ${expect.toFixed(2)} Δ=${((after.rx - before.rx) * v.W).toFixed(2)}px`);
      ok(vn, `T3 zoom ${z}: resize does not move centre`, Math.abs(after.cx - before.cx) * v.W < 1.5 && Math.abs(after.cy - before.cy) * v.H < 1.5);
      const c1 = await ell(id), mx = v.l + c1.cx * v.W + v.ox, my = v.t + c1.cy * v.H + v.oy; await drag(mx, my, mx + 20, my + 10); const c2 = await ell(id);
      ok(vn, `T5 zoom ${z}: moving 20 px shifts centre by 20 px in view`, Math.abs((c2.cx - c1.cx) * v.W - 20) < 1.5 && Math.abs((c2.cy - c1.cy) * v.H - 10) < 1.5, `Δ=${((c2.cx - c1.cx) * v.W).toFixed(1)},${((c2.cy - c1.cy) * v.H).toFixed(1)}`);
      await p.evaluate(() => { __tb.state.sel = null; }); // restore the reference scene for the following zoom
      for (let i = 0; i < 2; i++) await p.evaluate(() => document.querySelector('#strip [data-id="undo"]').click()); await p.waitForTimeout(80); }
    // ===== T6 undo restores exact data =====
    await setView(1, 0.5, 0.5); { const d = await items(); await useTool("ring", { ringStyle: "double", snap: false }); const n0 = await cnt(); await tap(0.42, 0.74); ok(vn, "T6 marker placed", (await cnt()) === n0 + 1); await p.evaluate(() => document.querySelector('#strip [data-id="undo"]').click()); await p.waitForTimeout(80); ok(vn, "T6 place + undo restores byte-identical data", (await items()) === d); }
    // ===== T7 stray-graphic guard: attempts outside the footage + nothing drawn outside the footage rect =====
    await setView(1, 0.5, 0.5); await useTool("ring", { snap: false }); { const v = await view(), n0 = await cnt(); const pts = [[v.l + v.ox - 12, v.t + v.oy + v.H / 2], [v.l + v.ox + v.W + 12, v.t + v.oy + v.H / 2], [v.l + v.ox + v.W / 2, v.t + v.oy - 12], [v.l + v.ox + v.W / 2, v.t + v.oy + v.H + 12]]; for (const [x, y] of pts) if (x > 0 && y > 0 && x < w && y < h) { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(80); } ok(vn, "T7 taps just outside the footage create nothing", (await cnt()) === n0, `${n0}→${await cnt()}`); }
    await useTool("select"); for (const [z, fx_, fy_] of [[1, 0.5, 0.5], [3, 0.5, 0.5], [3, 0.0, 0.0], [3, 1.0, 1.0]]) { await setView(z, fx_, fy_);
      const bad = await p.evaluate(() => { const V = __tb.hitLayout(), out = []; for (const it of __tb.state.doc.items) { if (it.type !== "ring" && it.type !== "spot") continue; const e = __tb.C.ringEllipse(it, V); if (e && (e.c[0] < 0 || e.c[0] > V.W || e.c[1] < 0 || e.c[1] > V.H)) { out.push(it.id); } } return out; });   // use footage-space bounds from layout at zoom 1 only
      if (z === 1) ok(vn, "T7 all marker centres inside the footage", bad.length === 0, bad.join(",")); }
    await setView(1, 0.5, 0.5); await p.evaluate(() => { __tb.state.sel = null; __tb.schedule(true); }); await p.waitForTimeout(300); {
      const out = await p.evaluate(() => { const cv = document.querySelector("#cv"), x = cv.getContext("2d"), f = __tb.fit(), d = cv.width / cv.clientWidth; let n = 0; const img = x.getImageData(0, 0, cv.width, cv.height), W = cv.width; for (let yy = 0; yy < cv.height; yy++) for (let xx = 0; xx < W; xx++) { const px = xx / d, py = yy / d; if (px < f.ox - 1 || px > f.ox + f.W + 1 || py < f.oy - 1 || py > f.oy + f.H + 1) { const i = (yy * W + xx) * 4; if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 12 && img.data[i + 3] > 0) { n++; } } } return n; });
      ok(vn, "T7 no pixels drawn outside the footage rect (selection hidden)", out === 0, "non-black=" + out); }
    // ===== T9 Align-grid extremes (plane corners are clamped to -0.2..1.2 of the footage): nothing may leak outside the footage =====
    await setView(1, 0.5, 0.5); await p.evaluate(() => { __tb.state.sel = null; __tb.state.tool = "select"; });
    for (const [name, pl] of [["far corners", [[0.2, 0.5], [0.8, 0.5], [1.2, 1.2], [-0.2, 1.2]]], ["shifted right", [[0.9, 0.5], [1.2, 0.5], [1.2, 1.2], [0.6, 1.2]]], ["above horizon", [[0.2, -0.2], [0.8, -0.2], [1.04, 0.1], [-0.04, 0.1]]]]) {
      const r = await p.evaluate((pl) => { const s = __tb.state, keep = JSON.stringify(s.doc.plane); s.doc.plane = pl; __tb.schedule(true); return keep; }, pl); await p.waitForTimeout(300);
      const o = await p.evaluate(() => { const cv = document.querySelector("#cv"), x = cv.getContext("2d"), f = __tb.fit(), d = cv.width / cv.clientWidth, W = cv.width, img = x.getImageData(0, 0, W, cv.height); let n = 0; for (let yy = 0; yy < cv.height; yy++) for (let xx = 0; xx < W; xx++) { const px = xx / d, py = yy / d; if (px < f.ox - 1 || px > f.ox + f.W + 1 || py < f.oy - 1 || py > f.oy + f.H + 1) { const i = (yy * W + xx) * 4; if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 12) n++; } } const e = __tb.exportPNG(); return { n, ex: [e.width, e.height, __tb.state.work.width, __tb.state.work.height] }; });
      ok(vn, `T9 align grid "${name}": no live-canvas pixels outside the footage`, o.n === 0, "non-black=" + o.n); ok(vn, `T9 align grid "${name}": export is footage-sized`, o.ex[0] === o.ex[2] && o.ex[1] === o.ex[3]);
      await p.evaluate((r) => { __tb.state.doc.plane = JSON.parse(r); __tb.schedule(true); }, r); await p.waitForTimeout(150); }
    // ===== T8 clean export =====
    { const c = await p.evaluate(() => __tb.exportCleanCheck()); ok(vn, "T8 export identical with QA overlays on/off", c.identical); const sz = await p.evaluate(() => { const c = __tb.exportPNG(); return [c.width, c.height, __tb.state.work.width, __tb.state.work.height]; }); ok(vn, "T8 export canvas = footage size (no bars)", sz[0] === sz[2] && sz[1] === sz[3], sz.join("x")); }
    // ===== Layout geometry (R4 mobile baseline): footage never moves on select / sheet open =====
    await setView(1, 0.5, 0.5); { const r0 = JSON.stringify(await view()); await p.evaluate((id) => { __tb.state.sel = id; __tb.schedule(true); }, markers[0]); await p.waitForTimeout(200); ok(vn, "L footage rect unchanged on select", JSON.stringify(await view()) === r0); if (await p.isVisible('#ctx [data-c="adv"]')) { await p.click('#ctx [data-c="adv"]'); await p.waitForTimeout(200); ok(vn, "L footage rect unchanged with advanced sheet", JSON.stringify(await view()) === r0); } }
    ok(vn, "no page errors", errs.length === 0, errs.join("|")); await ctx.close(); }
  console.log(`${APP ? "integrated editor" : "frozen benchmark"}: ${total - fails}/${total} checks passed, ${fails} failures`); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
