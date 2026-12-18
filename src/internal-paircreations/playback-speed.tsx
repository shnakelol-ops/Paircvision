// Playback speed for the Clip Editor and Match Highlights preview. PLAYBACK ONLY:
// it sets the <video> element's playbackRate. Clip timestamps, trims, source
// duration and every export (Mediabunny, not the element) are unaffected.
import type { CSSProperties } from "react";

export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const speedLabel = (s: number) => `${s}×`;

/** Sets the rate and keeps it across reloads/seeks of the same element. */
export function applyPlaybackSpeed(v: HTMLMediaElement | null | undefined, rate: number): void {
  if (!v) return;
  try {
    v.defaultPlaybackRate = rate;
    v.playbackRate = rate;
    // Keep the voice natural when slowed (the default in current browsers; stated so it holds on Android WebViews).
    (v as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = true;
  } catch {
    /* a browser that refuses a rate keeps playing at 1× */
  }
}

const S: Record<string, CSSProperties> = {
  row: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
  label: { fontSize: 13, opacity: 0.75, marginRight: 4 },
  btn: { minHeight: 44, minWidth: 54, borderRadius: 10, border: "1px solid #275C3B", background: "transparent", color: "inherit", font: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer", padding: "0 10px" },
  on: { background: "#7CFF72", color: "#03100B", borderColor: "#7CFF72" },
};

export function SpeedControl({ rate, onChange }: { rate: number; onChange: (r: PlaybackSpeed) => void }) {
  return (
    <div style={S.row} role="radiogroup" aria-label="Playback speed" data-testid="speed-control">
      <span style={S.label} aria-hidden="true">Speed</span>
      {PLAYBACK_SPEEDS.map((s) => (
        <button key={s} type="button" role="radio" aria-checked={rate === s} aria-label={`Playback speed ${speedLabel(s)}`} style={{ ...S.btn, ...(rate === s ? S.on : null) }} onClick={() => onChange(s)}>
          {speedLabel(s)}
        </button>
      ))}
    </div>
  );
}
