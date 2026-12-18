// Montage Maker backgrounds — drawn behind the foreground media, identically for the on-screen
// previews and the MP4. Everything is procedural Canvas drawing (no image assets, no downloads, no
// animation). Scenes use a seeded random sequence, so a given size always draws the same picture.
import { GRADIENT_BACKGROUNDS, SOLID_BACKGROUNDS, normalizeBackground, normalizeHex, type Background } from "./montage-plan";

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
/** A decoded picture (ImageBitmap, canvas or <img>). Decode it once and reuse it. */
export type BackgroundPicture = { width: number; height: number } & CanvasImageSource;

export const NAVY = { top: "#0b1428", bottom: "#050a16" } as const;
/** Light backgrounds get dark default title text (white text would vanish). */
export function isLightBackground(bg: Background): boolean {
  return normalizeBackground(bg) === "white";
}

/** Small deterministic generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function linear(ctx: Ctx, W: number, H: number, stops: readonly string[], diagonal = true): void {
  const g = ctx.createLinearGradient(0, 0, diagonal ? W * 0.45 : 0, H);
  stops.forEach((c, i) => g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function brandNavy(ctx: Ctx, W: number, H: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, NAVY.top);
  g.addColorStop(1, NAVY.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H * 1.05, 0, W / 2, H * 1.05, Math.max(W, H) * 0.6);
  glow.addColorStop(0, "rgba(22,163,74,0.20)");
  glow.addColorStop(1, "rgba(22,163,74,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

/** Fills the frame with the picture, cropping the overflow (cover), under a light darkening so captions stay readable. */
export function coverRect(srcW: number, srcH: number, W: number, H: number): { sx: number; sy: number; sw: number; sh: number } {
  const k = Math.max(W / srcW, H / srcH);
  const sw = W / k, sh = H / k;
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh };
}
export const IMAGE_BACKGROUND_DIM = 0.2;

function picture(ctx: Ctx, W: number, H: number, img: BackgroundPicture | null | undefined): void {
  if (!img || !img.width || !img.height) { brandNavy(ctx, W, H); return; }
  const r = coverRect(img.width, img.height, W, H);
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, W, H);
  ctx.fillStyle = `rgba(0,0,0,${IMAGE_BACKGROUND_DIM})`;
  ctx.fillRect(0, 0, W, H);
}

function dots(ctx: Ctx, rand: () => number, n: number, W: number, H: number, rMin: number, rMax: number, color: string, yMax = 1): void {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H * yMax, rMin + rand() * (rMax - rMin), 0, Math.PI * 2);
    ctx.fill();
  }
}

function christmas(ctx: Ctx, W: number, H: number): void {
  const u = Math.min(W, H);
  linear(ctx, W, H, ["#0a3d1f", "#06210f"], false);
  const rand = rng(1225);
  dots(ctx, rand, 70, W, H, u * 0.004, u * 0.011, "rgba(255,255,255,0.85)", 0.9);
  // Garland: a sagging string with red and gold baubles.
  ctx.strokeStyle = "rgba(20,90,44,1)";
  ctx.lineWidth = Math.max(2, u * 0.01);
  ctx.beginPath();
  ctx.moveTo(0, u * 0.05);
  ctx.quadraticCurveTo(W / 2, u * 0.2, W, u * 0.05);
  ctx.stroke();
  const bauble = (t: number) => {
    const x = t * W, y = (1 - t) * (1 - t) * u * 0.05 + 2 * t * (1 - t) * u * 0.2 + t * t * u * 0.05;
    return [x, y] as const;
  };
  for (let i = 1; i < 12; i++) {
    const [x, y] = bauble(i / 12);
    ctx.fillStyle = i % 2 ? "#dc2626" : "#facc15";
    ctx.beginPath();
    ctx.arc(x, y + u * 0.012, u * 0.017, 0, Math.PI * 2);
    ctx.fill();
  }
  // Snowy ground and two simple trees.
  ctx.fillStyle = "rgba(245,250,255,0.95)";
  ctx.beginPath();
  ctx.ellipse(W * 0.3, H + u * 0.02, W * 0.7, u * 0.16, 0, 0, Math.PI * 2);
  ctx.ellipse(W * 0.85, H + u * 0.03, W * 0.55, u * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  const tree = (cx: number, base: number, size: number) => {
    ctx.fillStyle = "#0f6b33";
    for (let i = 0; i < 3; i++) {
      const w = size * (1 - i * 0.22), top = base - size * (0.5 + i * 0.4), bot = base - size * i * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx, top - size * 0.35);
      ctx.lineTo(cx + w / 2, bot);
      ctx.lineTo(cx - w / 2, bot);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(cx, base - size * 1.55, size * 0.07, 0, Math.PI * 2);
    ctx.fill();
  };
  tree(W * 0.14, H - u * 0.07, u * 0.2);
  tree(W * 0.9, H - u * 0.09, u * 0.26);
}

function halloween(ctx: Ctx, W: number, H: number): void {
  const u = Math.min(W, H);
  linear(ctx, W, H, ["#120a1f", "#2a1240", "#4a1d0a"], false);
  const rand = rng(1031);
  dots(ctx, rand, 40, W, H, u * 0.0025, u * 0.006, "rgba(255,240,200,0.75)", 0.6);
  // Moon with a soft glow.
  const mx = W * 0.72, my = H * 0.18, mr = u * 0.13;
  const glow = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 3);
  glow.addColorStop(0, "rgba(255,200,120,0.45)");
  glow.addColorStop(1, "rgba(255,200,120,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#f6d98c";
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  // Bats.
  const bat = (x: number, y: number, s: number) => {
    ctx.fillStyle = "#0b0612";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.7, x - s, y - s * 0.15);
    ctx.quadraticCurveTo(x - s * 0.7, y + s * 0.05, x - s * 0.45, y + s * 0.08);
    ctx.quadraticCurveTo(x - s * 0.2, y + s * 0.3, x, y + s * 0.15);
    ctx.quadraticCurveTo(x + s * 0.2, y + s * 0.3, x + s * 0.45, y + s * 0.08);
    ctx.quadraticCurveTo(x + s * 0.7, y + s * 0.05, x + s, y - s * 0.15);
    ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.7, x, y);
    ctx.fill();
  };
  bat(W * 0.25, H * 0.12, u * 0.07);
  bat(W * 0.45, H * 0.22, u * 0.05);
  bat(W * 0.12, H * 0.28, u * 0.045);
  // Ground glow and jagged hills.
  const g = ctx.createLinearGradient(0, H * 0.75, 0, H);
  g.addColorStop(0, "rgba(234,88,12,0)");
  g.addColorStop(1, "rgba(234,88,12,0.45)");
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.75, W, H * 0.25);
  ctx.fillStyle = "#0b0612";
  ctx.beginPath();
  ctx.moveTo(0, H);
  const base = H - u * 0.08;
  const step = Math.max(1, Math.round(W / (u * 0.12)));
  for (let i = 0; i <= step; i++) ctx.lineTo((i / step) * W, base - (i % 2 ? u * 0.07 : 0) - rand() * u * 0.04);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
}

function celebration(ctx: Ctx, W: number, H: number): void {
  const u = Math.min(W, H);
  linear(ctx, W, H, ["#1b1147", "#3b1670", "#6d1f6b"], false);
  const glow = ctx.createRadialGradient(W / 2, H * 0.9, 0, W / 2, H * 0.9, Math.max(W, H) * 0.7);
  glow.addColorStop(0, "rgba(250,204,21,0.28)");
  glow.addColorStop(1, "rgba(250,204,21,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const rand = rng(2024);
  const colours = ["#facc15", "#f472b6", "#60a5fa", "#34d399", "#f87171", "#ffffff"];
  const n = Math.round((W * H) / (u * u) * 70);
  for (let i = 0; i < n; i++) {
    const x = rand() * W, y = rand() * H, w = u * (0.012 + rand() * 0.016), h = w * (0.35 + rand() * 0.4), a = rand() * Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = colours[Math.floor(rand() * colours.length)];
    ctx.globalAlpha = 0.85;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** Paints the whole frame background. `image` is used only for "image" (decode once, pass the same picture each time). */
export function paintBackground(ctx: Ctx, W: number, H: number, bg: Background, image?: BackgroundPicture | null): void {
  const b = normalizeBackground(bg);
  if (b === "brand") return brandNavy(ctx, W, H);
  if (b === "image") return picture(ctx, W, H, image);
  if (b.startsWith("custom:")) {
    ctx.fillStyle = normalizeHex(b.slice(7)) ?? "#000000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  if (b.startsWith("gradient:")) {
    const g = GRADIENT_BACKGROUNDS.find((x) => `gradient:${x.id}` === b);
    return g ? linear(ctx, W, H, g.stops) : brandNavy(ctx, W, H);
  }
  if (b.startsWith("scene:")) {
    ctx.save();
    if (b === "scene:christmas") christmas(ctx, W, H);
    else if (b === "scene:halloween") halloween(ctx, W, H);
    else celebration(ctx, W, H);
    ctx.restore();
    return;
  }
  const solid = SOLID_BACKGROUNDS.find((s) => s.id === b);
  ctx.fillStyle = solid?.hex ?? "#000000";
  ctx.fillRect(0, 0, W, H);
}
