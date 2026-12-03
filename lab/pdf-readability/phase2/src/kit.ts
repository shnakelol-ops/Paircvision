// kit.ts — drawing kit for the Phase 2 trial pages (EXPERIMENT, not production).
//
// Option C analytical-page palette, A4-proportioned canvas (no stretch), a
// configurable font family, and a recorder that notes every player statistic a
// page shows so completeness can be checked against production output.

export const A4_W = 1920;
export const A4_H = 1358;                    // 1920 / √2 → A4 landscape, drawn 1:1 on the PDF page
export const PX_TO_PT = (297 / 25.4 * 72) / A4_W;   // 0.4385 pt per canvas px when printed on A4

export const C = {
  bg: "#F8FAFC", panel: "#FFFFFF", ink: "#0F172A", ink2: "#334155", ink3: "#475569",
  rule: "#E2E8F0", band: "#F1F5F9", band2: "#EEF2F7",
  home: "#0E7490", away: "#BE185D", pos: "#166534", neg: "#B91C1C", warn: "#92400E",
  // Canonical data fills (CLAUDE.md visual language) + darker outlines for ≥3:1 on white.
  koWon: "#22d3ee", koWonEdge: "#0e7490", koLost: "#fb7185", koLostEdge: "#be123c",
  toWon: "#a78bfa", toWonEdge: "#6d28d9", toLost: "#f97316", toLostEdge: "#c2410c",
  score: "#4ade80", scoreEdge: "#15803d", wide: "#ef4444", wideEdge: "#b91c1c",
  neutral: "#94a3b8", neutralEdge: "#475569",
};

export type FontSpec = { family: string; label: string; weights: { regular: number; medium: number; bold: number } };
export const FONTS: Record<string, FontSpec> = {
  roboto: { family: "Roboto", label: "Roboto (Android system font, current)", weights: { regular: 400, medium: 500, bold: 700 } },
  inter: { family: "Inter", label: "Inter", weights: { regular: 400, medium: 500, bold: 700 } },
  atkinson: { family: "Atkinson Hyperlegible", label: "Atkinson Hyperlegible", weights: { regular: 400, medium: 700, bold: 700 } },
  sourcesans: { family: "Source Sans 3", label: "Source Sans 3", weights: { regular: 400, medium: 600, bold: 700 } },
  plex: { family: "IBM Plex Sans", label: "IBM Plex Sans", weights: { regular: 400, medium: 500, bold: 700 } },
};

export type Coverage = { player: string; stat: string; shown: string };

export class Page {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  coverage: Coverage[] = [];
  name: string;
  constructor(public spec: FontSpec, name: string, w = A4_W, h = A4_H) {
    this.name = name;
    this.canvas = document.createElement("canvas");
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext("2d")!;
    this.ctx.fillStyle = C.bg; this.ctx.fillRect(0, 0, w, h);
  }
  get W() { return this.canvas.width; }
  get H() { return this.canvas.height; }

  font(px: number, weight: "regular" | "medium" | "bold" = "regular", italic = false): string {
    return `${italic ? "italic " : ""}${this.spec.weights[weight]} ${px}px "${this.spec.family}", sans-serif`;
  }

  /** Truncations made with "…" (should stay 0: text is shrunk to fitMin first). */
  truncations: string[] = [];
  /** Every string drawn through text(), for integrity checks. */
  texts: string[] = [];
  sizes: number[] = [];
  text(s: string, x: number, y: number, o: { px: number; w?: "regular" | "medium" | "bold"; color?: string; align?: CanvasTextAlign; base?: CanvasTextBaseline; italic?: boolean; maxW?: number; fitMin?: number } ): number {
    const c = this.ctx;
    let px = o.px;
    c.font = this.font(px, o.w ?? "regular", o.italic);
    if (o.maxW) while (px > (o.fitMin ?? o.px) && c.measureText(s).width > o.maxW) { px--; c.font = this.font(px, o.w ?? "regular", o.italic); }
    c.fillStyle = o.color ?? C.ink;
    c.textAlign = o.align ?? "left";
    c.textBaseline = o.base ?? "middle";
    let str = s;
    if (o.maxW && c.measureText(str).width > o.maxW) {
      while (str.length > 1 && c.measureText(str + "…").width > o.maxW) str = str.slice(0, -1);
      str += "…"; this.truncations.push(s);
    }
    c.fillText(str, x, y);
    this.texts.push(str); this.sizes.push(px);
    return c.measureText(str).width;
  }
  measure(s: string, px: number, w: "regular" | "medium" | "bold" = "regular"): number {
    this.ctx.font = this.font(px, w); return this.ctx.measureText(s).width;
  }
  rect(x: number, y: number, w: number, h: number, fill: string) { this.ctx.fillStyle = fill; this.ctx.fillRect(x, y, w, h); }
  hline(x0: number, x1: number, y: number, color = C.rule, w = 1) {
    const c = this.ctx; c.strokeStyle = color; c.lineWidth = w;
    const yy = Math.round(y) + (w % 2 ? 0.5 : 0);
    c.beginPath(); c.moveTo(x0, yy); c.lineTo(x1, yy); c.stroke();
  }
  bar(x: number, y: number, w: number, h: number, fill: string, edge: string) {
    if (w <= 0) return;
    const c = this.ctx; c.fillStyle = fill; c.fillRect(x, y, w, h);
    c.strokeStyle = edge; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, Math.max(0, w - 2), h - 2);
  }
  /** Record that this page shows `stat` for `player` as `shown`. */
  cov(player: string, stat: string, shown: string) { this.coverage.push({ player, stat, shown }); }

  /** Option C analytical page header: brand bar, title, subtitle, page number, wordmark. */
  header(title: string, subtitle: string, pageLabel: string, teamAccent?: string): number {
    const g = this.ctx.createLinearGradient(0, 0, this.W, 0);
    g.addColorStop(0, "#7dd3fc"); g.addColorStop(1, "#a78bfa");
    this.ctx.fillStyle = g; this.ctx.fillRect(0, 0, this.W, 8);
    if (teamAccent) this.rect(40, 34, 8, 64, teamAccent);
    const tx = teamAccent ? 64 : 40;
    this.text(title, tx, 52, { px: 44, w: "bold" });
    this.text(subtitle, tx, 92, { px: 26, color: C.ink2 });
    this.text(pageLabel, this.W - 40, 52, { px: 24, color: C.ink2, align: "right" });
    this.text("PáircVision", this.W - 40, 92, { px: 24, w: "medium", color: C.ink3, align: "right" });
    this.hline(40, this.W - 40, 122, C.rule, 2);
    return 140;
  }
  footer(left: string, right?: string) {
    this.text(left, 40, this.H - 30, { px: 20, color: C.ink3 });
    if (right) this.text(right, this.W - 40, this.H - 30, { px: 20, color: C.ink3, align: "right" });
  }
}

export async function loadFonts(base: URL): Promise<Record<string, number>> {
  const files: [string, string, number][] = [];
  for (const w of [400, 500, 600, 700]) {
    files.push(["Inter", `inter-latin-${w}-normal.woff2`, w]);
    files.push(["Source Sans 3", `source-sans-3-latin-${w}-normal.woff2`, w]);
    files.push(["IBM Plex Sans", `ibm-plex-sans-latin-${w}-normal.woff2`, w]);
  }
  for (const w of [400, 700]) files.push(["Atkinson Hyperlegible", `atkinson-hyperlegible-latin-${w}-normal.woff2`, w]);
  const t: Record<string, number> = {};
  await Promise.all(files.map(async ([fam, file, w]) => {
    const t0 = performance.now();
    const ff = new FontFace(fam, `url(${new URL(file, base).href})`, { weight: String(w) });
    await ff.load(); (document.fonts as unknown as Set<FontFace>).add(ff);
    t[`${fam} ${w}`] = Math.round(performance.now() - t0);
  }));
  // Roboto comes from the system (fontconfig), as on Android.
  await document.fonts.load(`400 20px "Roboto"`); await document.fonts.load(`700 20px "Roboto"`); await document.fonts.load(`500 20px "Roboto"`);
  return t;
}
