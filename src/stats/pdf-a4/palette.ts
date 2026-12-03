// Full Review PDF — Option C "Hybrid Professional" palettes (owner-approved, Phase 3).
// Dark navy for the cover and chapter pages, off-white for analytical pages.
// Data colours are the canonical PáircVision event colours (CLAUDE.md); the
// darker "edge" shades outline them so bars keep ≥3:1 against white.

export type PdfTone = "dark" | "light";

export type PdfPalette = {
  bg: string; panel: string; ink: string; ink2: string; ink3: string;
  rule: string; band: string; band2: string;
  home: string; away: string; pos: string; neg: string; warn: string;
};

export const LIGHT: PdfPalette = {
  bg: "#F8FAFC", panel: "#FFFFFF", ink: "#0F172A", ink2: "#334155", ink3: "#475569",
  rule: "#E2E8F0", band: "#F1F5F9", band2: "#EEF2F7",
  home: "#0E7490", away: "#BE185D", pos: "#166534", neg: "#B91C1C", warn: "#92400E",
};

export const DARK: PdfPalette = {
  bg: "#0D1117", panel: "#111827", ink: "#F8FAFC", ink2: "#CBD5E1", ink3: "#94A3B8",
  rule: "rgba(255,255,255,0.12)", band: "rgba(255,255,255,0.035)", band2: "rgba(255,255,255,0.06)",
  home: "#67E8F9", away: "#FB7185", pos: "#4ADE80", neg: "#FC8181", warn: "#FBBF24",
};

export const paletteFor = (tone: PdfTone): PdfPalette => (tone === "dark" ? DARK : LIGHT);

/** Canonical data fills with darker outlines (light pages). */
export const DATA = {
  koWon: ["#22d3ee", "#0e7490"], koLost: ["#fb7185", "#be123c"],
  toWon: ["#a78bfa", "#6d28d9"], toLost: ["#f97316", "#c2410c"],
  score: ["#4ade80", "#15803d"], wide: ["#ef4444", "#b91c1c"],
  neutral: ["#94a3b8", "#475569"], neutralLight: ["#cbd5e1", "#475569"],
} as const;
