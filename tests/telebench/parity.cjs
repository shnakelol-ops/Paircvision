// Pixel-parity golden test: the integrated (TypeScript) engine must render byte-identical PNGs to the frozen R4 benchmark
// for every graphic type, spotlight preset/mode, both styles and both coordinate spaces.
//   node tests/telebench/parity.cjs --app=http://host:port      (needs a running `vite preview`/dev server; synthetic fixtures only)
const { chromium } = require("playwright"); const http = require("http"); const fs = require("fs"); const path = require("path"); const crypto = require("crypto");
const appArg = process.argv.find((a) => a.startsWith("--app=")); if (!appArg) { console.error("usage: parity.cjs --app=http://host:port"); process.exit(2); } const APP = appArg.slice(6).replace(/\/$/, "");
const ROOT = path.join(__dirname, "..", "..", "public"); const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css" };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r); });
const md5 = (s) => crypto.createHash("md5").update(s).digest("hex");
const base = (id, extra) => ({ id, space: "plane", color: "#22d3ee", width: 1, ...extra });
const PRE = { subtle: 0.75, standard: 1.25, strong: 2.1 };
function scenes() {
  const S = {};
  S.rings = { items: [base("i1", { type: "ring", style: "hex", p: [18, 26], r: 6 }), base("i2", { type: "ring", style: "double", p: [30, 28], r: 5, dk: 1.4, color: "#fb7185" }), base("i3", { type: "ring", style: "single", p: [44, 24], r: 7, color: "#fbbf24" }), base("i4", { type: "ring", style: "double", p: [0.5, 0.85], r: 4, space: "screen", color: "#7CFF72" })] };
  for (const [pre, inten] of Object.entries(PRE)) for (const mode of ["premium", "volumetric", "ground"]) S[`spot-${pre}-${mode}`] = { items: [base("i1", { type: "spot", mode, preset: pre, p: [30, 27], r: 6, intensity: inten, beamR: 5.6, beamW: 2.2, color: "#ffffff" }), base("i2", { type: "spot", mode, preset: pre, p: [0.2, 0.8], r: 5, space: "screen", intensity: inten, beamR: 4, beamW: 1.6, color: "#fbbf24" })] };
  S.arrows = { items: [base("i1", { type: "arrow", style: "tapered", space: "screen", pts: [[0.1, 0.9], [0.3, 0.6], [0.5, 0.85]] }), base("i2", { type: "arrow", style: "solid", space: "screen", pts: [[0.55, 0.9], [0.7, 0.75], [0.9, 0.9]], color: "#fb7185" }), base("i3", { type: "arrow", style: "dashed", space: "plane", pts: [[10, 30], [25, 20], [40, 30]], color: "#a78bfa" })] };
  S.zones = { items: [base("i1", { type: "zone", shape: "poly", space: "screen", pts: [[0.1, 0.5], [0.4, 0.5], [0.4, 0.7], [0.1, 0.7]] }), base("i2", { type: "zone", shape: "ellipse", space: "screen", pts: [[0.55, 0.5], [0.9, 0.72]], color: "#fbbf24" }), base("i3", { type: "zone", shape: "poly", space: "plane", pts: [[12, 22], [30, 22], [34, 34], [8, 34]], color: "#f97316" })] };
  S.links = { items: [base("i1", { type: "ring", style: "double", p: [14, 28], r: 5 }), base("i2", { type: "ring", style: "double", p: [30, 24], r: 5 }), base("i3", { type: "ring", style: "double", p: [46, 29], r: 5 }), base("i4", { type: "link", ids: ["i1", "i2", "i3"], closed: false })] };
  S.mixed = { items: [...S.zones.items.map((i) => ({ ...i, id: "z" + i.id })), ...S.arrows.items.map((i) => ({ ...i, id: "a" + i.id })), base("r1", { type: "ring", style: "hex", p: [20, 26], r: 6 }), base("s1", { type: "spot", mode: "premium", preset: "standard", p: [34, 27], r: 6, intensity: 1.25, beamR: 5.6, beamW: 2.2, color: "#ffffff" })] };
  return S;
}
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const benchUrl = `http://127.0.0.1:${srv.address().port}/telebench/index.html`;
  const b = await chromium.launch(); let fails = 0, total = 0; const ok = (n, c, x = "") => { total++; if (!c) { fails++; console.log("  FAIL", n, x); } };
  // integrated editor: Match Clipper -> pause -> Telestrate
  const ca = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }); const A = await ca.newPage();
  await A.goto(`${APP}/internal/match-clipper?teletest=1`); await A.waitForTimeout(600); await A.setInputFiles('input[aria-label="Match video file"]', path.join(__dirname, "fixtures", "pitch-1280.webm"));
  await A.waitForFunction(() => { const v = document.querySelector("video"); return v && v.readyState >= 2 && isFinite(v.duration); }, null, { timeout: 15000 });
  await A.evaluate(() => new Promise((r) => { const v = document.querySelector("video"); v.onseeked = r; v.currentTime = 1.0; })); await A.click('[data-testid="mc-telestrate"]'); await A.waitForFunction(() => window.__tb && window.__tb.state.work, null, { timeout: 15000 });
  const frameUrl = await A.evaluate(() => __tb.state.work.toDataURL("image/png")); const aHorizon = await A.evaluate(() => [__tb.state.horizon, JSON.stringify(__tb.state.doc.plane)]);
  // frozen benchmark on the identical pixels
  const cb = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }); const B = await cb.newPage(); await B.goto(benchUrl); await B.waitForTimeout(600);
  await B.evaluate(async (u) => { const im = new Image(); im.src = u; await im.decode(); const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; c.getContext("2d").drawImage(im, 0, 0); __tb.setWork(c); }, frameUrl);
  const bHorizon = await B.evaluate(() => [__tb.state.horizon, JSON.stringify(__tb.state.doc.plane)]);
  ok("scene analysis (horizon + default grid) identical", aHorizon[0] === bHorizon[0] && aHorizon[1] === bHorizon[1], `${aHorizon} vs ${bHorizon}`);
  const render = (pg, doc, family) => pg.evaluate(([doc, family]) => { const s = __tb.state; s.doc = JSON.parse(JSON.stringify(doc)); s.family = family; s.sel = null; return __tb.exportPNG().toDataURL("image/png"); }, [doc, family]);
  const plane = JSON.parse(aHorizon[1]); let n = 0;
  for (const [name, sc] of Object.entries(scenes())) for (const family of ["broadcast", "flat"]) { const doc = { plane, items: sc.items, nextId: 99 }; const [a, bb] = [await render(A, doc, family), await render(B, doc, family)]; n++; ok(`parity ${name} / ${family}`, md5(a) === md5(bb) && a.length > 2000, `${md5(a)} vs ${md5(bb)}`); }
  ok("parity scenes rendered", n === 28, "n=" + n);
  { const empty = md5(await render(A, { plane, items: [], nextId: 1 }, "broadcast")); let drawn = 0; for (const [, sc] of Object.entries(scenes())) if (md5(await render(A, { plane, items: sc.items, nextId: 99 }, "broadcast")) !== empty) drawn++; ok("every golden scene actually draws graphics (differs from the bare frame)", drawn === 14, "drawn=" + drawn); }
  console.log(`engine parity (TypeScript engine vs frozen R4 benchmark): ${total - fails}/${total} checks passed, ${fails} failures`); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
