// Full Review PDF — bundled Inter (SIL Open Font License 1.1, see
// src/assets/fonts/inter/OFL.txt). Files ship inside the app build and are
// precached by the service worker, so PDF export never downloads a font and
// works offline. Latin + Latin Extended subsets cover Irish names: fadas
// (á é í ó ú) and the dotted consonants of older Irish spelling (ḃ ċ ḋ ḟ ġ ṁ ṗ ṡ ṫ).

/** Family name used for the PDF canvases (distinct from any system "Inter"). */
export const PDF_FONT_FAMILY = "PV Inter";
/**
 * The same files at size-adjust 93%: Inter at Roboto's measured width (Roboto 14.6 vs
 * Inter 15.7 em-widths for the same sentence). Used on pages not yet redesigned at A4,
 * whose fixed layouts were fitted to Roboto — they get Inter's letterforms without any
 * text growing into its neighbours.
 */
export const PDF_FONT_FAMILY_COMPAT = "PV Inter Compat";
const FALLBACK = `Roboto, "Segoe UI", Arial, sans-serif`;

export type PdfWeight = 400 | 500 | 600 | 700;

/** CSS font string for canvas text in the bundled family. */
export function pdfFont(px: number, weight: PdfWeight = 400, italic = false): string {
  return `${italic ? "italic " : ""}${weight} ${px}px "${PDF_FONT_FAMILY}", ${FALLBACK}`;
}

const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

// Static `new URL(..., import.meta.url)` per file: Vite bundles each file as a hashed asset.
const FILES: { weight: PdfWeight; latin: URL; ext: URL }[] = [
  { weight: 400, latin: new URL("../../assets/fonts/inter/inter-latin-400-normal.woff2", import.meta.url), ext: new URL("../../assets/fonts/inter/inter-latin-ext-400-normal.woff2", import.meta.url) },
  { weight: 500, latin: new URL("../../assets/fonts/inter/inter-latin-500-normal.woff2", import.meta.url), ext: new URL("../../assets/fonts/inter/inter-latin-ext-500-normal.woff2", import.meta.url) },
  { weight: 600, latin: new URL("../../assets/fonts/inter/inter-latin-600-normal.woff2", import.meta.url), ext: new URL("../../assets/fonts/inter/inter-latin-ext-600-normal.woff2", import.meta.url) },
  { weight: 700, latin: new URL("../../assets/fonts/inter/inter-latin-700-normal.woff2", import.meta.url), ext: new URL("../../assets/fonts/inter/inter-latin-ext-700-normal.woff2", import.meta.url) },
];

export type PdfFontStatus = { ready: boolean; ms: number; reason?: string };
let pending: Promise<PdfFontStatus> | null = null;
let status: PdfFontStatus = { ready: false, ms: 0, reason: "not loaded" };

export function pdfFontStatus(): PdfFontStatus { return status; }

/**
 * Loads the bundled faces once per session (later calls reuse the result).
 * Resolves — never rejects — so an export cannot fail on fonts; if the faces
 * cannot load in time the PDF falls back to the system sans-serif and the
 * status says why. No network host other than the app's own origin is used.
 */
export function ensurePdfFonts(timeoutMs = 5000): Promise<PdfFontStatus> {
  if (pending) return pending;
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const now = () => Math.round((typeof performance !== "undefined" ? performance.now() : 0) - t0);
  const doc = typeof document !== "undefined" ? (document as Document & { fonts?: FontFaceSet }) : undefined;
  if (typeof FontFace === "undefined" || !doc?.fonts) {
    status = { ready: false, ms: 0, reason: "FontFace API unavailable" };
    return (pending = Promise.resolve(status));
  }
  const load = Promise.all(FILES.flatMap(({ weight, latin, ext }) => [
    [latin, LATIN] as const, [ext, LATIN_EXT] as const,
  ].flatMap(([url, range]) => [PDF_FONT_FAMILY, PDF_FONT_FAMILY_COMPAT].map(async (fam) => {
    const descriptors: FontFaceDescriptors & { sizeAdjust?: string } = { weight: String(weight), style: "normal", unicodeRange: range };
    if (fam === PDF_FONT_FAMILY_COMPAT) descriptors.sizeAdjust = "93%";
    const face = new FontFace(fam, `url(${url.href}) format("woff2")`, descriptors);
    await face.load();
    (doc.fonts as unknown as { add(f: FontFace): void }).add(face);
  })))).then((): PdfFontStatus => ({ ready: true, ms: now() }));
  const timeout = new Promise<PdfFontStatus>((resolve) => setTimeout(() => resolve({ ready: false, ms: now(), reason: `timed out after ${timeoutMs} ms` }), timeoutMs));
  pending = Promise.race([load, timeout])
    .catch((err: unknown): PdfFontStatus => ({ ready: false, ms: now(), reason: err instanceof Error ? err.message : String(err) }))
    .then((s) => { status = s; if (!s.ready) pending = null; return s; });
  return pending;
}
