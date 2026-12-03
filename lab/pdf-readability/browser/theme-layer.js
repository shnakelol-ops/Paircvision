// theme-layer.js — PDF visual readability EXPERIMENT (not production).
//
// Injected as a Playwright init script before any application code runs.
// window.__PV_THEME_NAME selects the theme:
//   baseline            no change (capture only)
//   probe               no change + colour / font inventory
//   refined-dark        Option A — Refined Dark
//   professional-light  Option B — Professional Light
// (Option C — Hybrid Professional is assembled from A's cover/chapter pages and
//  B's analytical pages by tools/build-comparison.py; a production version would
//  pick the palette per page.)
//
// Mechanism: CanvasRenderingContext2D draw calls are wrapped. At the moment of
// each draw the current fillStyle / strokeStyle is passed through the theme's
// colour map (separately for text, shapes and lines, because the same colour can
// be a text colour on one call and a bar fill on the next), the call runs, and
// the original style is restored. Text strings, positions, sizes and every
// number the page builders compute are untouched.
(() => {
  const THEME = window.__PV_THEME_NAME || "baseline";
  const P = CanvasRenderingContext2D.prototype;
  const PAGE_MIN_W = 1000;

  // ── colour utilities ─────────────────────────────────────────────────────────
  const cache = new Map();
  function parse(c) {
    if (typeof c !== "string") return null;
    let m = /^#([0-9a-f]{6})$/i.exec(c);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
    m = /^#([0-9a-f]{3})$/i.exec(c);
    if (m) { const h = m[1]; return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1]; }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    return null;
  }
  const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  const fmt = (r, g, b, a) => (a >= 0.999 ? hex(r, g, b) : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`);
  function lin(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  const isNeutral = (r, g, b) => hsl(r, g, b)[1] < 0.28 || (Math.max(r, g, b) - Math.min(r, g, b)) < 28;

  // Hue families → semantic role. Canonical PáircVision hues (CLAUDE.md visual language).
  function family(r, g, b) {
    const [h, s] = hsl(r, g, b);
    if (s < 0.28 || (Math.max(r, g, b) - Math.min(r, g, b)) < 28) return "neutral";
    if (h >= 345 || h < 15) return "red";        // #ef4444 #f87171 #fb7185(pink≈350)
    if (h < 45) return "orange";                 // #f97316 #fb923c
    if (h < 65) return "amber";                  // #fbbf24 #facc15
    if (h < 170) return "green";                 // #16a34a #4ade80 #22c55e #34d399
    if (h < 200) return "cyan";                  // #22d3ee #06b6d4
    if (h < 250) return "blue";                  // #60a5fa #7dd3fc #38bdf8 #3b82f6
    if (h < 290) return "purple";                // #a78bfa #8b5cf6
    return "pink";                               // #f472b6 #e879f9
  }

  // ── theme maps ────────────────────────────────────────────────────────────────
  // Each map takes [r,g,b,a] and returns a CSS colour string or null (= unchanged).

  const BG_DARK = new Set(["#0d1117", "#0b1220", "#0f172a", "#0a0f1a", "#111827", "#0b1428", "#161b22", "#0c1424"]);

  // Option A — Refined Dark: keep navy; text becomes white / high-contrast grey;
  // blue body text becomes white; saturated text kept only where it carries
  // meaning (team, outcome); hairline grids and low-alpha box outlines removed.
  const A = {
    text([r, g, b, a]) {
      const L = lum(r, g, b); const f = family(r, g, b);
      if (f === "neutral") {
        if (L >= 0.55) return fmt(248, 250, 252, Math.max(a, 0.98));      // primary → near white
        if (L >= 0.12) return fmt(203, 213, 225, Math.max(a, 0.95));      // secondary → #cbd5e1 (≥ 11:1 on navy)
        return fmt(148, 163, 184, 1);                                     // faint → #94a3b8 (≥ 6.9:1)
      }
      if (f === "blue") return fmt(241, 245, 249, Math.max(a, 0.98));     // blue body text → white
      if (f === "cyan") return fmt(103, 232, 249, 1);                     // headings accent #67e8f9
      if (f === "purple") return fmt(196, 181, 253, 1);                   // #c4b5fd
      if (f === "green") return fmt(74, 222, 128, 1);                     // #4ade80 canonical
      if (f === "red") return fmt(252, 129, 129, 1);                      // #fc8181 (≥ 6.5:1 on navy)
      if (f === "pink") return fmt(251, 113, 133, 1);
      if (f === "amber") return fmt(251, 191, 36, 1);
      if (f === "orange") return fmt(251, 146, 60, 1);
      return null;
    },
    shape([r, g, b, a], ctx, bb) {
      const f = family(r, g, b);
      // Faint white tints: large panel backgrounds (> 60px tall) are removed —
      // their edges are the "box lines"; row bands that guide the eye across a
      // table row are kept at one soft level.
      if (f === "neutral" && lum(r, g, b) > 0.5 && a < 0.08) {
        if (bb && bb[3] - bb[1] > 60) return "drop";
        return fmt(255, 255, 255, Math.min(a, 0.035));
      }
      return null;
    },
    line([r, g, b, a], w) {
      const f = family(r, g, b);
      // Decorative hairlines (≤ 2px, alpha < 0.3 white/grey) are dropped.
      if (w <= 2.01 && a < 0.3 && (f === "neutral")) return "drop";
      // Opaque dark-grey grid lines (#1e293b, #21262d…) on navy are dropped too.
      if (w <= 2.01 && f === "neutral" && lum(r, g, b) < 0.04 && a >= 0.3) return "drop";
      return null;
    },
  };

  // Option B — Professional Light: off-white page, dark slate type, deeper
  // semantic colours for text, white panels separated by #E2E8F0 hairlines.
  // Pitch drawings (green turf, white markings) are left as they are.
  const LIGHT = { bg: [248, 250, 252], panel: [255, 255, 255], text: [15, 23, 42], text2: [71, 85, 105], sep: [226, 232, 240] };
  const B = {
    text([r, g, b, a]) {
      const L = lum(r, g, b); const f = family(r, g, b);
      if (f === "neutral") {
        if (L >= 0.55) return fmt(...LIGHT.text, 1);
        if (L >= 0.12) return fmt(...LIGHT.text2, 1);
        if (L >= 0.03) return fmt(82, 98, 122, 1);                       // faint → #52627a (≥ 5.6:1 on tints)
        return fmt(...LIGHT.text, 1);                                    // dark text (on light chips) stays dark
      }
      if (f === "blue") return fmt(30, 64, 175, 1);                      // #1e40af
      if (f === "cyan") return fmt(14, 116, 144, 1);                     // #0e7490
      if (f === "purple") return fmt(109, 40, 217, 1);                   // #6d28d9
      if (f === "green") return fmt(22, 101, 52, 1);                     // #166534 (#15803d measured 4.2–4.4:1 on tinted strips)
      if (f === "red" || f === "pink") return fmt(185, 28, 28, 1);       // #b91c1c
      if (f === "amber") return fmt(146, 64, 14, 1);                     // #92400e
      if (f === "orange") return fmt(154, 52, 18, 1);                    // #9a3412
      return null;
    },
    shape([r, g, b, a], ctx) {
      const f = family(r, g, b); const L = lum(r, g, b);
      if (f === "neutral") {
        if (L < 0.02 && a > 0.9) return fmt(...LIGHT.bg, a);             // page background navy → off-white
        if (L < 0.06 && a > 0.5) return fmt(...LIGHT.panel, a);          // panels / cards → white
        if (L > 0.5 && a < 0.2) return fmt(15, 23, 42, Math.min(a * 0.6, 0.04)); // white tints → faint slate tint
        if (L > 0.5) return fmt(...LIGHT.text, a);                       // white markers / dots → slate
        if (L < 0.2) return fmt(226, 232, 240, a);                       // slate fills (track bars) → #e2e8f0
        return fmt(148, 163, 184, a);
      }
      // Dark-tinted panels (navy-blue, dark green, dark red header strips) → pale tints.
      if (L < 0.06 && a > 0.5) {
        const map = { blue: [243, 248, 255], cyan: [241, 253, 255], green: [245, 253, 248], red: [254, 245, 245], pink: [253, 245, 249], purple: [248, 246, 255], amber: [255, 252, 240], orange: [255, 249, 242] };
        return fmt(...(map[f] || LIGHT.panel), a);
      }
      // Translucent colour tints on navy become translucent tints on white (same hue).
      if (a < 0.35) return fmt(r, g, b, Math.min(a * 0.9, 0.18));
      return null; // saturated data fills (bars, markers) keep their canonical colours
    },
    line([r, g, b, a], w, ctx) {
      const f = family(r, g, b); const L = lum(r, g, b);
      if (f === "neutral") {
        if (w <= 2.01 && a < 0.3) return "drop";                         // decorative hairlines
        if (L < 0.06) return fmt(...LIGHT.sep, 1);                       // dark separators → #e2e8f0
        if (L > 0.5) return fmt(203, 213, 225, 1);                       // white strokes → #cbd5e1
        return fmt(203, 213, 225, 1);
      }
      if (L < 0.06) return fmt(...LIGHT.sep, 1);
      return null;
    },
  };

  const MAPS = { "refined-dark": A, "professional-light": B };
  const M = MAPS[THEME] || null;

  // ── stroke definition: Options A/B thicken regular-weight text ≤ 24px by
  // drawing a 0.45px outline in the text's own colour after the fill. Glyph
  // advance widths are unchanged, so no text moves, wraps or overflows (a switch
  // to Roboto Medium was tried first and widened short labels by up to 17px).
  const DEFINE_W = 0.45;
  function wantsDefinition(font) {
    const m = /^(?:(italic)\s+)?(?:(normal|bold|\d{3})\s+)?(\d+(?:\.\d+)?)px\s+(.*)$/.exec(font);
    if (!m) return false;
    const [, , weight, px] = m;
    if (weight && weight !== "normal" && weight !== "400") return false;
    return +px <= 24;
  }
  // Dimmed text (inactive-player rows are drawn at globalAlpha 0.38) is drawn
  // opaque in the theme's muted colour instead: still visibly dimmed next to the
  // primary rows, but readable (alpha dimming fails contrast, worst on light).
  const DIM_BELOW = 0.62;
  const DIM_COLOUR = { "refined-dark": "#94a3b8", "professional-light": "#52627a" };

  // ── pitch detection: drawing inside renderPitch-style turf is left untouched ──
  // A shape fill in the canonical turf greens marks the context as "pitch" until
  // the next restore()/save() boundary closes. Cheap heuristic: turf greens have
  // hue 90–160 and luminance 0.03–0.25 and are filled over large areas.
  function isTurf([r, g, b]) {
    const [h, s] = hsl(r, g, b); const L = lum(r, g, b);
    return h >= 85 && h <= 165 && s >= 0.2 && L >= 0.015 && L <= 0.3;
  }

  // ── inventory (probe) ─────────────────────────────────────────────────────────
  const inv = { text: {}, shape: {}, line: {}, fonts: {} };
  window.__pvInventory = THEME === "probe" ? inv : null;
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

  // ── per-canvas capture: text + lines ─────────────────────────────────────────
  const texts = new WeakMap();
  const lines = new WeakMap();
  const push = (map, canvas, rec) => { let a = map.get(canvas); if (!a) { a = []; map.set(canvas, a); } a.push(rec); };
  const isPage = (c) => c && c.width >= PAGE_MIN_W;

  function mapped(ctx, kind, style, extra) {
    if (typeof style !== "string") return null;
    const rgba = parse(style);
    if (!rgba) return null;
    rgba[3] *= 1; // style alpha only; globalAlpha handled by the canvas
    if (window.__pvInventory) bump(inv[kind], `${style}${kind === "line" ? ` w${extra}` : ""}`);
    if (!M) return null;
    return kind === "line" ? M.line(rgba, extra, ctx) : kind === "shape" ? M.shape(rgba, ctx, extra) : M.text(rgba, ctx);
  }

  function withStyle(ctx, prop, value, fn) {
    if (value == null) return fn();
    const prev = ctx[prop];
    ctx[prop] = value;
    try { return fn(); } finally { ctx[prop] = prev; }
  }

  // Path tracking for line inventory.
  const paths = new WeakMap();
  const curPath = (ctx) => { let p = paths.get(ctx); if (!p) { p = { segs: [], last: null, start: null, bb: null }; paths.set(ctx, p); } return p; };
  const tx = (ctx, x, y) => { const t = ctx.getTransform(); return [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f]; };
  const grow = (p, x, y) => { if (!p.bb) p.bb = [x, y, x, y]; else { p.bb[0] = Math.min(p.bb[0], x); p.bb[1] = Math.min(p.bb[1], y); p.bb[2] = Math.max(p.bb[2], x); p.bb[3] = Math.max(p.bb[3], y); } };

  // ── pitch protection: anything drawn wholly inside a turf rectangle is left as
  // production draws it (turf, stripes, markings, markers, labels on the pitch).
  function pitchRects(canvas) { return canvas.__pvPitchRects || (canvas.__pvPitchRects = []); }
  function inPitch(ctx, bb) {
    if (!bb) return false;
    for (const r of ctx.canvas.__pvPitchRects || []) {
      if (bb[0] >= r[0] - 2 && bb[1] >= r[1] - 2 && bb[2] <= r[2] + 2 && bb[3] <= r[3] + 2) return true;
    }
    return false;
  }
  const isTurfStyle = (st) => (typeof st === "string" ? (() => { const c = parse(st); return c && isTurf(c); })() : !!(st && st.__pvTurf));
  const origBegin = P.beginPath;
  P.beginPath = function () { paths.set(this, { segs: [], last: null, start: null, bb: null }); return origBegin.apply(this, arguments); };
  const origMove = P.moveTo;
  P.moveTo = function (x, y) { const p = curPath(this); p.last = tx(this, x, y); p.start = p.last; grow(p, ...p.last); return origMove.apply(this, arguments); };
  const origLine = P.lineTo;
  P.lineTo = function (x, y) { const p = curPath(this); const to = tx(this, x, y); grow(p, ...to); if (p.last) p.segs.push([p.last, to]); p.last = to; return origLine.apply(this, arguments); };
  for (const fn of ["arc", "arcTo", "ellipse", "bezierCurveTo", "quadraticCurveTo"]) {
    const o = P[fn]; if (!o) continue;
    P[fn] = function (...a) {
      const p = curPath(this); p.curved = true; p.last = null;
      if (fn === "arc" || fn === "ellipse") { const r = fn === "arc" ? a[2] : Math.max(a[2], a[3]); const c1 = tx(this, a[0] - r, a[1] - r), c2 = tx(this, a[0] + r, a[1] + r); grow(p, ...c1); grow(p, ...c2); }
      else for (let i = 0; i + 1 < a.length; i += 2) grow(p, ...tx(this, a[i], a[i + 1]));
      return o.apply(this, a);
    };
  }
  for (const fn of ["rect", "roundRect"]) {
    const o = P[fn]; if (!o) continue;
    P[fn] = function (x, y, w, h) {
      const p = curPath(this);
      const a = tx(this, x, y), b2 = tx(this, x + w, y), c = tx(this, x + w, y + h), d = tx(this, x, y + h);
      p.segs.push([a, b2], [b2, c], [c, d], [d, a]); grow(p, ...a); grow(p, ...c);
      return o.apply(this, arguments);
    };
  }

  function recordLines(ctx, segs, style, how, drawn = true) {
    if (!isPage(ctx.canvas) && !ctx.canvas.__pvTrack) return;
    for (const [a, b] of segs) {
      const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
      const len = Math.max(dx, dy);
      if (len < 60) continue;
      const orient = dy < 0.01 ? "H" : dx < 0.01 ? "V" : null;
      if (!orient) continue;
      push(lines, ctx.canvas, {
        how, orient, x0: +a[0].toFixed(2), y0: +a[1].toFixed(2), x1: +b[0].toFixed(2), y1: +b[1].toFixed(2),
        w: ctx.lineWidth, style: String(style), ga: ctx.globalAlpha, drawn,
      });
    }
  }

  // ── wrapped draw calls ───────────────────────────────────────────────────────
  const origStrokeText = P.strokeText;
  for (const fn of ["fillText", "strokeText"]) {
    const orig = P[fn];
    P[fn] = function (t, x, y, maxWidth) {
      const prop = fn === "fillText" ? "fillStyle" : "strokeStyle";
      const style = this[prop];
      const pt = tx(this, x, y);
      const onPitch = inPitch(this, [pt[0], pt[1], pt[0], pt[1]]);
      const col = onPitch ? null : mapped(this, "text", style);
      if (window.__pvInventory) bump(inv.fonts, this.font);
      const define = M && !onPitch && fn === "fillText" && wantsDefinition(this.font);
      const dimmed = M && !onPitch && this.globalAlpha < DIM_BELOW;
      const run = () => {
        try {
          const tr = this.getTransform();
          const m = this.measureText(String(t));
          push(texts, this.canvas, {
            t: String(t), fn, x: +(tr.a * x + tr.c * y + tr.e).toFixed(1), y: +(tr.b * x + tr.d * y + tr.f).toFixed(1),
            w: +(m.width * Math.abs(tr.a || 1)).toFixed(1), font: this.font, fill: String(this[prop]), orig: String(style),
            ga: this.globalAlpha, maxWidth: maxWidth ?? null, align: this.textAlign, base: this.textBaseline,
          });
        } catch { /* capture never breaks rendering */ }
        const r = orig.apply(this, arguments);
        if (define) {
          const ps = this.strokeStyle, pw = this.lineWidth, pj = this.lineJoin;
          this.strokeStyle = this.fillStyle; this.lineWidth = DEFINE_W; this.lineJoin = "round";
          origStrokeText.call(this, t, x, y);
          this.strokeStyle = ps; this.lineWidth = pw; this.lineJoin = pj;
        }
        return r;
      };
      const textCol = dimmed ? DIM_COLOUR[THEME] : col && col !== "drop" ? col : null;
      return withStyle(this, prop, textCol, () => withStyle(this, "globalAlpha", dimmed ? 1 : null, run));
    };
  }

  for (const fn of ["fill", "fillRect"]) {
    const orig = P[fn];
    P[fn] = function (...args) {
      const style = this.fillStyle;
      const rgba = typeof style === "string" ? parse(style) : null;
      let bb;
      if (fn === "fillRect") {
        const [x, y, w, h] = args; const a = tx(this, x, y), c = tx(this, x + w, y + h);
        bb = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
      } else bb = curPath(this).bb;
      // A large turf-coloured fill defines a pitch: remember it, draw it as is.
      if (bb && isTurfStyle(style) && (bb[2] - bb[0]) * (bb[3] - bb[1]) > 20000) {
        pitchRects(this.canvas).push(bb.slice());
        return orig.apply(this, args);
      }
      if (inPitch(this, bb)) return orig.apply(this, args);
      // Thin filled rectangles are lines too.
      if (fn === "fillRect") {
        const [x, y, w, h] = args;
        if ((Math.abs(h) <= 2.01 && Math.abs(w) >= 60) || (Math.abs(w) <= 2.01 && Math.abs(h) >= 60)) {
          const horiz = Math.abs(h) <= 2.01;
          const lc = rgba ? mapped(this, "line", style, horiz ? Math.abs(h) : Math.abs(w)) : null;
          if (isPage(this.canvas)) push(lines, this.canvas, { how: "fillRect", orient: horiz ? "H" : "V", x0: +bb[0].toFixed(2), y0: +bb[1].toFixed(2), x1: +bb[2].toFixed(2), y1: +bb[3].toFixed(2), w: horiz ? Math.abs(h) : Math.abs(w), style: String(style), ga: this.globalAlpha, drawn: lc !== "drop" });
          if (rgba) {
            if (lc === "drop") return undefined;
            return withStyle(this, "fillStyle", lc, () => orig.apply(this, args));
          }
        }
      }
      const col = mapped(this, "shape", style, bb);
      if (col === "drop") return undefined;
      return withStyle(this, "fillStyle", col, () => orig.apply(this, args));
    };
  }

  for (const fn of ["stroke", "strokeRect"]) {
    const orig = P[fn];
    P[fn] = function (...args) {
      const style = this.strokeStyle;
      let segs, bb;
      if (fn === "strokeRect") {
        const [x, y, w, h] = args;
        const a = tx(this, x, y), b2 = tx(this, x + w, y), c = tx(this, x + w, y + h), d = tx(this, x, y + h);
        segs = [[a, b2], [b2, c], [c, d], [d, a]];
        bb = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
      } else { segs = curPath(this).segs; bb = curPath(this).bb; }
      if (inPitch(this, bb)) { recordLines(this, segs, style, fn); return orig.apply(this, args); }
      const col = mapped(this, "line", style, this.lineWidth);
      recordLines(this, segs, style, fn, !(col === "drop" && (fn === "strokeRect" || !curPath(this).curved)));
      if (col === "drop") {
        // Only drop straight-line paths; curves (arcs, rings, markers) are kept.
        if (fn === "strokeRect" || !curPath(this).curved) return undefined;
        return orig.apply(this, args);
      }
      return withStyle(this, "strokeStyle", col, () => orig.apply(this, args));
    };
  }

  // Gradients: colour stops pass through the shape map, except turf gradients.
  for (const fn of ["createLinearGradient", "createRadialGradient"]) {
    const orig = P[fn];
    P[fn] = function (...args) {
      const g = orig.apply(this, args);
      const ctx = this;
      const add = g.addColorStop.bind(g);
      g.addColorStop = (o, c) => {
        const rgba = parse(c);
        if (rgba && isTurf(rgba)) { g.__pvTurf = true; return add(o, c); }
        const m = mapped(ctx, "shape", c, null); return add(o, m && m !== "drop" ? m : c);
      };
      return g;
    };
  }

  // Offscreen canvases composited into a page carry their texts / lines over.
  const origDraw = P.drawImage;
  P.drawImage = function (src, ...rest) {
    try {
      if (src instanceof HTMLCanvasElement) {
        for (const r of texts.get(src) || []) push(texts, this.canvas, { ...r, nested: true });
      }
    } catch { /* ignore */ }
    return origDraw.call(this, src, ...rest);
  };

  // ── page capture at the moment the app rasterises a page ────────────────────
  window.__pvPages = [];
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (type, q) {
    try {
      const mem = performance.memory?.usedJSHeapSize;
      if (mem && isPage(this)) window.__pvHeapPeak = Math.max(window.__pvHeapPeak || 0, mem);
      if (isPage(this) && type === "image/jpeg" && window.__PV_CAPTURE !== false) {
        window.__pvPages.push({
          w: this.width, h: this.height, png: origToDataURL.call(this, "image/png"),
          texts: texts.get(this) ?? [], lines: lines.get(this) ?? [],
        });
      }
    } catch { /* ignore */ }
    return origToDataURL.apply(this, arguments);
  };
})();
