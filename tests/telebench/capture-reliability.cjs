// Phase 1 P0: frame-capture reliability. Desktop Chromium only (never a real Samsung): the blank-frame faults are INJECTED to exercise recovery.
//   node tests/telebench/capture-reliability.cjs --app=http://host:port [portrait|landscape]     Synthetic fixtures only.
const { chromium } = require("playwright"); const fs = require("fs"); const path = require("path");
const appArg = process.argv.find((a) => a.startsWith("--app=")); if (!appArg) { console.error("usage: capture-reliability.cjs --app=URL [portrait|landscape]"); process.exit(2); }
const APP = appArg.slice(6).replace(/\/$/, ""), only = process.argv.slice(2).find((a) => !a.startsWith("--")), FX = (f) => path.join(__dirname, "fixtures", f);
const VPS = { portrait: [412, 915], landscape: [915, 412] }; const png = (f) => "data:image/png;base64," + fs.readFileSync(FX(f)).toString("base64");
let fails = 0, total = 0; const ok = (vn, n, c, x = "") => { total++; if (!c) { fails++; console.log(`  FAIL [${vn}] ${n} ${x}`); } };
const INIT = () => {
  // Live-canvas tracker + fault injection (drawImage / createImageBitmap from <video> return an empty picture while the counters are > 0).
  window.__cv = []; const ce = document.createElement.bind(document); document.createElement = (t, o) => { const e = ce(t, o); if (String(t).toLowerCase() === "canvas") window.__cv.push(new WeakRef(e)); return e; };
  window.__fault = 0; window.__faultBmp = 0; window.__faultAll = false; window.__drawn = 0;
  const di = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (s, ...a) { if (s instanceof HTMLVideoElement) { window.__drawn++; if (window.__faultAll || window.__fault > 0) { window.__fault--; return; } } return di.call(this, s, ...a); };
  const cb = window.createImageBitmap; window.createImageBitmap = function (s, ...a) { if (s instanceof HTMLVideoElement && (window.__faultAll || window.__faultBmp > 0)) { window.__faultBmp--; return cb.call(window, new ImageData(8, 8)); } return cb.call(window, s, ...a); };
};
(async () => {
  const b = await chromium.launch();
  for (const [vn, [w, h]] of Object.entries(VPS)) { if (only && only !== vn) continue;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }); await ctx.addInitScript(INIT); const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push((e.stack || e.message).split("\n").slice(0, 2).join(" <- ")));
    const open = async (video) => { await p.goto(`${APP}/internal/match-clipper?teletest=1`); await p.waitForTimeout(400); await p.setInputFiles('input[aria-label="Match video file"]', FX(video)); await p.waitForFunction(() => { const v = document.querySelector("video"); return v && v.readyState >= 2 && isFinite(v.duration); }, null, { timeout: 20000 }); };
    const vid = () => p.evaluate(() => { const v = document.querySelector("video"); return { t: v.currentTime, paused: v.paused, w: v.videoWidth, h: v.videoHeight, rs: v.readyState }; });
    const seekSettled = (t) => p.evaluate((t) => new Promise((r) => { const v = document.querySelector("video"); v.onseeked = r; v.currentTime = t; }), t);
    const ready = () => p.waitForFunction(() => (window.__tb && window.__tb.state.work) || document.querySelector('[data-testid="telestration-error"]'), null, { timeout: 15000 });
    const enter = async () => { await p.click('[data-testid="mc-telestrate"]'); await ready(); };
    const edOpen = () => p.evaluate(() => !!document.querySelector(".tele-root") && !!(window.__tb && window.__tb.state.work));
    const errShown = () => p.locator('[data-testid="telestration-error"]').count();
    const blank = () => p.evaluate(() => { const w = __tb.state.work, g = w.getContext("2d"); let lit = 0; for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const d = g.getImageData(Math.floor((i + 0.5) / 24 * w.width), Math.floor((j + 0.5) / 24 * w.height), 1, 1).data; if (d[3] > 0 && d[0] + d[1] + d[2] > 6) lit++; } return lit < 2; });
    const hash = () => p.evaluate(() => { const w = __tb.state.work, d = w.getContext("2d").getImageData(0, 0, w.width, w.height).data; let hh = 2166136261; for (let i = 0; i < d.length; i += 7) { hh ^= d[i]; hh = Math.imul(hh, 16777619); } return hh >>> 0; });
    const closeClean = async () => { await p.click('#strip [data-id="close"]'); if (await p.locator('[data-testid="tele-discard"]').count()) await p.click('[data-testid="tele-discard"]'); await p.waitForFunction(() => !document.querySelector(".tele-root"), null, { timeout: 5000 }); };
    const liveBig = () => p.evaluate(() => { let n = 0, px = 0; for (const r of window.__cv) { const c = r.deref(); if (c && !c.isConnected && c.width * c.height >= 100000) { n++; px += c.width * c.height; } } return { n, px }; });
    const diffRef = (f) => p.evaluate(async (u) => { const im = new Image(); im.src = u; await im.decode(); const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d"); x.drawImage(im, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data, wk = __tb.state.work, b = wk.getContext("2d").getImageData(0, 0, wk.width, wk.height).data; let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; } return s / n; }, png(f));

    // ===== 1. 30 consecutive open → annotate → close → reopen cycles =====
    await open("motion-640.webm"); let blanks = 0, errors = 0, drifted = 0, notPaused = 0, annotated = 0; const times = [0.4, 1.0, 1.6, 2.2, 0.9];
    for (let i = 0; i < 30; i++) { const t = times[i % 5]; await seekSettled(t); await p.click('[data-testid="mc-telestrate"]'); await ready();
      if (await errShown()) { errors++; await p.click('[data-testid="tele-back"]'); continue; }
      if (await blank()) blanks++;
      await p.evaluate(() => { const s = __tb.state; s.tool = "ring"; s.ringStyle = "double"; s.snap = false; s.space = "screen"; __tb.schedule(true); }); const v0 = await p.evaluate(() => { const f = __tb.fit(), r = document.querySelector("#cv").getBoundingClientRect(); return [r.left + f.ox + 0.5 * f.W, r.top + f.oy + 0.6 * f.H]; }); await p.mouse.move(v0[0], v0[1]); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(60); if ((await p.evaluate(() => __tb.state.doc.items.length)) === 1) annotated++;
      await closeClean(); const v = await vid(); if (Math.abs(v.t - t) > 0.05) drifted++; if (!v.paused) notPaused++; }
    ok(vn, "1a 30/30 cycles opened an editor with a real picture (no blank, no error)", blanks === 0 && errors === 0, `blank=${blanks} err=${errors}`);
    ok(vn, "1b 30/30 cycles accepted an annotation", annotated === 30, "" + annotated);
    ok(vn, "1c after every close the player is exactly where it was, paused", drifted === 0 && notPaused === 0, `drift=${drifted} playing=${notPaused}`);
    await p.waitForTimeout(200); const live = await liveBig(); if (process.env.DBG) console.log(await p.evaluate(() => window.__cv.map((r) => r.deref()).filter((c) => c && c.width * c.height >= 100000).map((c) => [c.width, c.height, c.isConnected, c.id]))); ok(vn, "1d editor canvases are released on close (no large detached canvas still holding pixels after 30 cycles)", live.px === 0, JSON.stringify(live));

    // ===== 2. repeated capture of the same frame is identical =====
    await seekSettled(1.0); const hs = []; for (let i = 0; i < 6; i++) { await enter(); hs.push(await hash()); if (i === 0) ok(vn, "2a first capture matches an independent decode at t=1.00", (await diffRef("ref-motion-1.0.png")) < 6); await closeClean(); }
    ok(vn, "2b six consecutive captures of the same frame are pixel-identical", new Set(hs).size === 1, hs.join(","));
    // ===== 3. immediately after seeking (no wait) =====
    for (const [t, ref] of [[1.0, "ref-motion-1.0.png"], [0.96, "ref-motion-0.96.png"], [1.04, "ref-motion-1.04.png"]]) { await p.evaluate((t) => { document.querySelector("video").currentTime = t; }, t); await p.click('[data-testid="mc-telestrate"]'); await ready();
      ok(vn, `3 tap right after a seek to ${t}: opens, not blank, correct frame`, !(await errShown()) && !(await blank()) && (await diffRef(ref)) < 6); if (!(await errShown())) await closeClean(); else await p.click('[data-testid="tele-back"]'); }
    // ===== 4/5. paused playback, and immediately after pressing play =====
    await seekSettled(0.5); await enter(); ok(vn, "4 capture while paused", !(await blank())); await closeClean();
    let okPlay = 0; for (let i = 0; i < 8; i++) { await p.evaluate(() => document.querySelector("video").play()); await p.waitForTimeout(40 + i * 60); await p.click('[data-testid="mc-telestrate"]'); await ready(); const fine = !(await errShown()) && !(await blank()) && (await vid()).paused; if (fine) okPlay++; if (!(await errShown())) await closeClean(); else await p.click('[data-testid="tele-back"]'); }
    ok(vn, "5 capture straight after Play: 8/8 open on a real picture with the player paused", okPlay === 8, "" + okPlay);

    // ===== 6. different sources (VP9/WebM, real H.264 MP4, portrait, 4K) =====
    for (const [f, label] of [["portrait-360.webm", "portrait WebM"], ["h264-720.mp4", "H.264 MP4 1280x720"], ["h264-portrait-360.mp4", "H.264 MP4 portrait"], ["uhd-3840.webm", "4K WebM"]]) { await open(f); const dims = await vid(); await seekSettled(Math.min(1.3, 0.5)); let good = 0; for (let i = 0; i < 4; i++) { await enter(); const wh = await p.evaluate(() => [__tb.state.work.width, __tb.state.work.height]); if (!(await errShown()) && !(await blank()) && (wh[0] === Math.min(dims.w, 3840) || dims.w > 3840)) good++; await closeClean(); } ok(vn, `6 ${label}: 4/4 captures real, native size`, good === 4, `${good} (${dims.w}x${dims.h})`); }
    // ===== 7. injected failures: transient blank frames are recovered automatically =====
    await open("h264-720.mp4"); await seekSettled(2.0); const vBefore = await vid();
    await p.evaluate(() => { window.__fault = 1; }); await enter(); ok(vn, "7a drawImage blank once -> still opens on a real frame without any user action", (await edOpen()) && !(await blank()));
    const rep1 = await p.evaluate(() => document.querySelector("video") && null); await closeClean();
    await p.evaluate(() => { window.__fault = 4; }); await enter(); ok(vn, "7b drawImage blank on 4 reads -> recovered by retry ladder", (await edOpen()) && !(await blank())); await closeClean();
    await p.evaluate(() => { window.__fault = 99; window.__faultBmp = 0; }); await enter(); ok(vn, "7c drawImage permanently blank -> ImageBitmap read supplies the frame", (await edOpen()) && !(await blank())); await closeClean(); await p.evaluate(() => { window.__fault = 0; });
    // ===== 8. unrecoverable failure: stays in Match Clipper, nothing lost, retry works =====
    await p.click("text=Mark Start"); await seekSettled(3.0); await p.click("text=Mark End"); await p.click("text=Save Clip"); await seekSettled(2.0); const marks = await p.locator(".mc-content").innerText();
    await p.evaluate(() => { window.__faultAll = true; }); const t0 = Date.now(); await p.click('[data-testid="mc-telestrate"]'); await p.waitForSelector('[data-testid="telestration-error"]', { timeout: 15000 }); const waited = Date.now() - t0;
    ok(vn, "8a total blank decoder: the editor is NOT opened (no blank canvas) and a plain error with Try again is shown", !(await edOpen()) && (await p.locator('[data-testid="tele-retry"]').count()) === 1, "");
    ok(vn, "8b the recovery is bounded (gave up within 12 s)", waited < 12000, waited + "ms");
    const vFail = await vid(); ok(vn, "8c player returned to the original timestamp, paused", Math.abs(vFail.t - 2.0) < 0.05 && vFail.paused, JSON.stringify(vFail));
    await p.click('[data-testid="tele-copy-diagnostics"]').catch(() => {}); await p.click('[data-testid="tele-back"]'); await p.waitForFunction(() => !document.querySelector('[data-testid="telestration-error"]'));
    const after = await p.locator(".mc-content").innerText(); ok(vn, "8d clip selection and project untouched after the failure", /Clips \(1\)/.test(after) && /Clips \(1\)/.test(marks), "");
    await p.click('[data-testid="mc-telestrate"]'); await p.waitForSelector('[data-testid="telestration-error"]', { timeout: 15000 }); await p.evaluate(() => { window.__faultAll = false; }); await p.click('[data-testid="tele-retry"]'); await p.waitForFunction(() => !document.querySelector('[data-testid="telestration-error"]'), null, { timeout: 15000 }); await ready();
    ok(vn, "8e Try again after the fault clears opens the editor on a real frame at the same timestamp", (await edOpen()) && !(await blank()) && Math.abs((await vid()).t - 2.0) < 0.05); await closeClean();
    // ===== 9. diagnostics =====
    await p.evaluate(() => { window.__faultAll = true; }); await p.click('[data-testid="mc-telestrate"]'); await p.waitForSelector('[data-testid="telestration-error"]', { timeout: 15000 }); await p.evaluate(() => { window.__faultAll = false; }); await p.click('[data-testid="tele-back"]');
    const diag = await p.evaluate(() => { const el = document.querySelector('[data-testid="diagnostics-report"]'); return el ? el.textContent : null; });
    let text = diag; if (!text) { const btn = p.getByRole("button", { name: /diagnostics/i }).first(); if (await btn.count()) { await btn.click().catch(() => {}); await p.waitForTimeout(200); text = await p.evaluate(() => { const el = document.querySelector('[data-testid="diagnostics-report"]'); return el ? el.textContent : null; }); } }
    ok(vn, "9 Match Clipper diagnostics include the capture log (attempts, readyState, seeking, time, size, method, retries, failure reason)", !!text && /telestration frame capture/.test(text) && /FAILED \(blank-frame\)/.test(text) && /readyState=\d/.test(text) && /seeking=(true|false)/.test(text) && /size=1280x720/.test(text) && /retries=4/.test(text) && /method=/.test(text), (text || "").slice(-400));
    ok(vn, "10 no page errors", errs.length === 0, errs.join(" | "));
    await ctx.close(); }
  await b.close(); console.log(`capture-reliability: ${total - fails}/${total} passed`); process.exit(fails ? 1 : 0);
})();
