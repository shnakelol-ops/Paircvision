// MM0.5 Samsung feasibility harness — /internal/montage-maker-lab.
// Not linked from the public app or the internal launcher; device testing only.
//
// One video + two images, fixed order and durations → one 1080×1920 H.264 MP4,
// rendered on this phone. Save / Share reuse the Match Clipper helpers
// (clip-share.ts) and the shared downloadClipBlob, unchanged.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { makeClipFile, shareClipFile, shareOutcomeMessage, shareSupport } from "../internal-match-clipper/clip-share";
import { downloadClipBlob } from "../features/shared/mediaClipExport";
import {
  IMAGE_SECONDS,
  OUTPUT_FPS,
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  VIDEO_MAX_SECONDS,
  checkInputs,
  formatBytes,
  formatSeconds,
  type EncodeLayout,
} from "./lab-plan";
import type { Capabilities, RenderProgress, RenderRequest, RenderResult } from "./lab-render";

export interface LabEngine {
  probe(): Promise<Capabilities>;
  render(req: RenderRequest, onProgress: (p: RenderProgress) => void, signal: AbortSignal): Promise<RenderResult>;
}

const realEngine: LabEngine = {
  probe: async () => (await import("./lab-render")).probeCapabilities(),
  render: async (req, onProgress, signal) => (await import("./lab-render")).renderLabMontage(req, onProgress, signal),
};

type Picks = { video: File | null; image1: File | null; image2: File | null };

const PHASE_LABEL: Record<RenderProgress["phase"], string> = {
  reading: "Reading files",
  video: "Encoding video",
  audio: "Encoding audio",
  finalising: "Finishing MP4",
  verifying: "Verifying MP4",
};

function yesNo(v: boolean | null): string {
  return v === null ? "unknown" : v ? "yes" : "no";
}

export function chooseLayout(caps: Capabilities | null, forced: string | null): EncodeLayout {
  if (forced === "rotated") return "rotated-landscape";
  if (forced === "portrait") return "portrait";
  if (caps && !caps.avcPortrait && caps.avcLandscape) return "rotated-landscape";
  return "portrait";
}

export function capabilityLines(c: Capabilities): string[] {
  return [
    `WebCodecs: ${yesNo(c.webCodecs)} · AudioEncoder API: ${yesNo(c.audioEncoderApi)} · OfflineAudioContext: ${yesNo(c.offlineAudio)}`,
    `H.264 1080×1920 (portrait): ${yesNo(c.avcPortrait)} · hardware (prefer-hardware): ${yesNo(c.avcPortraitHardware)}`,
    `H.264 1920×1080 (landscape, rotation fallback): ${yesNo(c.avcLandscape)} · H.264 720×1280: ${yesNo(c.avc720Portrait)}`,
    `AAC encoder (native): ${yesNo(c.aacNative)}`,
    `Device memory: ${c.deviceMemoryGb ?? "?"} GB · CPU cores: ${c.cores ?? "?"}`,
    `Browser: ${c.userAgent}`,
  ];
}

export function reportText(caps: Capabilities | null, result: RenderResult | null, picks: Picks, error: string | null): string {
  const lines = ["PáircVision Montage Maker — MM0.5 lab report", new Date().toISOString(), ""];
  if (caps) lines.push(...capabilityLines(caps), "");
  for (const [k, f] of Object.entries(picks)) if (f) lines.push(`${k}: ${f.name} (${f.type || "?"}, ${formatBytes(f.size)})`);
  if (error) lines.push("", `Error: ${error}`);
  if (result) {
    const t = result.timings;
    lines.push(
      "",
      `Output: ${formatBytes(result.blob.size)}, ${result.timeline.seconds.toFixed(2)} s planned, layout ${result.layout}`,
      `Encoder: ${result.encoderConfig ?? "?"}`,
      `Audio: ${result.audioNote}`,
      `Source video: ${result.source.width}×${result.source.height}, rotation ${result.source.rotation}, ${result.source.codec ?? "?"}, audio ${result.source.audioCodec ?? "none"}, ${result.source.seconds.toFixed(2)} s`,
      `Images: ${result.images.map((i) => `${i.width}×${i.height}`).join(", ")}`,
      `Time: total ${formatSeconds(t.totalMs)} (read ${formatSeconds(t.readMs)}, video ${formatSeconds(t.videoMs)}, audio ${formatSeconds(t.audioMs)}, finish ${formatSeconds(t.finaliseMs)}, verify ${formatSeconds(t.verifyMs)})`,
      `JS heap peak: ${result.heapPeakBytes === null ? "not reported" : formatBytes(result.heapPeakBytes)}`,
      "Verification:",
      ...result.checks.map((c) => `  ${c.pass ? "PASS" : "FAIL"} ${c.name}: ${c.detail}`),
    );
  }
  return lines.join("\n");
}

export default function MontageMakerLabScreen({ engine = realEngine }: { engine?: LabEngine }) {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [capsError, setCapsError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Picks>({ video: null, image1: null, image2: null });
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<RenderResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const params = useMemo(() => new URLSearchParams(typeof location === "undefined" ? "" : location.search), []);
  const forceVideoOnly = params.get("audio") === "off";
  const layout = chooseLayout(caps, params.get("layout"));
  const withAudio = !!caps?.aacNative && !forceVideoOnly;
  const busy = progress !== null;

  useEffect(() => {
    let live = true;
    engine.probe().then(
      (c) => live && setCaps(c),
      (e) => live && setCapsError(String((e as Error)?.message ?? e)),
    );
    return () => { live = false; };
  }, [engine]);

  const previewUrl = useMemo(() => (result ? URL.createObjectURL(result.blob) : null), [result]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const shareFile = useMemo(() => (result ? makeClipFile(result.blob, `paircvision-montage-lab-${Date.now()}.mp4`) : null), [result]);

  const problems = checkInputs(picks);
  const canCreate = !busy && problems.length === 0 && !!caps && (caps.avcPortrait || caps.avcLandscape);

  const pick = (key: keyof Picks) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setPicks((p) => ({ ...p, [key]: file }));
    setResult(null);
    setError(null);
  };

  const create = useCallback(async () => {
    if (!picks.video || !picks.image1 || !picks.image2) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setResult(null);
    setError(null);
    setShareMessage(null);
    setProgress({ phase: "reading", fraction: 0 });
    const started = performance.now();
    const timer = window.setInterval(() => setElapsedMs(performance.now() - started), 250);
    const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
    const lock = await nav.wakeLock?.request("screen").catch(() => null);
    try {
      const r = await engine.render(
        { video: picks.video, image1: picks.image1, image2: picks.image2, layout, withAudio },
        setProgress,
        controller.signal,
      );
      setResult(r);
    } catch (e) {
      const err = e as { message?: string; cancelled?: boolean };
      setError(err?.cancelled ? "Cancelled — nothing was kept." : String(err?.message ?? e));
    } finally {
      window.clearInterval(timer);
      setElapsedMs(performance.now() - started);
      setProgress(null);
      abortRef.current = null;
      await lock?.release().catch(() => undefined);
    }
  }, [engine, picks, layout, withAudio]);

  const share = async () => {
    if (!shareFile) return;
    setShareMessage(shareOutcomeMessage(await shareClipFile(shareFile)));
  };

  const copyReport = async () => {
    await navigator.clipboard?.writeText(reportText(caps, result, picks, error)).then(() => setCopied(true), () => setCopied(false));
  };

  const allPass = result?.checks.every((c) => c.pass) ?? false;

  return (
    <main style={S.page}>
      <a href="/internal" style={S.back}>← Internal</a>
      <h1 style={S.h1}>Montage Maker — Lab (MM0.5)</h1>
      <p style={S.muted}>Feasibility test. Everything is processed on this phone; nothing is uploaded.</p>

      <Card title="Encoder capabilities">
        {capsError && <p style={S.bad}>Could not check: {capsError}</p>}
        {!caps && !capsError && <p style={S.muted}>Checking…</p>}
        {caps && (
          <ul style={S.list} data-testid="capabilities">
            {capabilityLines(caps).map((l) => <li key={l}>{l}</li>)}
          </ul>
        )}
      </Card>

      <Card title="Media (fixed order)">
        <p style={S.muted}>
          Video (first {VIDEO_MAX_SECONDS} s) → Image 1 ({IMAGE_SECONDS} s) → Image 2 ({IMAGE_SECONDS} s). {OUTPUT_WIDTH}×{OUTPUT_HEIGHT}, {OUTPUT_FPS} fps, H.264. Whole picture shown, never cropped.
        </p>
        <FilePick label="1. Video" accept="video/*" file={picks.video} onChange={pick("video")} disabled={busy} />
        <FilePick label="2. Image 1" accept="image/*" file={picks.image1} onChange={pick("image1")} disabled={busy} />
        <FilePick label="3. Image 2" accept="image/*" file={picks.image2} onChange={pick("image2")} disabled={busy} />
        {problems.filter((p) => picks[p.field]).map((p) => <p key={p.field} style={S.bad}>{p.message}</p>)}
      </Card>

      <Card title="Create MP4">
        {caps && (
          <p style={S.muted} data-testid="export-mode">
            {withAudio ? "Audio: AAC track included." : forceVideoOnly ? "Video-only export (forced with ?audio=off)." : "Video-only export — this phone has no native AAC encoder."}
            {layout === "rotated-landscape" && " Encoding as 1920×1080 with 90° rotation (portrait when played)."}
          </p>
        )}
        <button type="button" style={S.primary} disabled={!canCreate} onClick={() => void create()}>Create MP4</button>
        {busy && progress && (
          <div style={{ marginTop: 12 }}>
            <div style={S.barOuter}><div style={{ ...S.barInner, width: `${Math.round(progress.fraction * 100)}%` }} /></div>
            <p style={S.muted} role="status">{PHASE_LABEL[progress.phase]} — {Math.round(progress.fraction * 100)}% — {formatSeconds(elapsedMs)}</p>
            <button type="button" style={S.secondary} onClick={() => abortRef.current?.abort()}>Cancel</button>
          </div>
        )}
        {error && <p style={S.bad} role="alert">{error}</p>}
      </Card>

      {result && previewUrl && (
        <Card title={allPass ? "Finished MP4 — verified" : "Finished MP4 — verification FAILED"}>
          <video src={previewUrl} controls playsInline style={S.video} />
          <p style={S.muted}>
            {formatBytes(result.blob.size)} · {result.timeline.seconds.toFixed(1)} s · rendered in {formatSeconds(result.timings.totalMs)}
          </p>
          <ul style={S.list} data-testid="checks">
            {result.checks.map((c) => (
              <li key={c.name} style={c.pass ? S.good : S.bad}>{c.pass ? "✓" : "✗"} {c.name}: {c.detail}</li>
            ))}
          </ul>
          <p style={S.muted}>{result.audioNote}</p>
          <div style={S.row}>
            <button type="button" style={S.primary} onClick={() => downloadClipBlob(result.blob, "video/mp4", "paircvision-montage-lab")}>Save MP4</button>
            {shareFile && shareSupport(shareFile).ok && <button type="button" style={S.secondary} onClick={() => void share()}>Share</button>}
          </div>
          {shareMessage && <p style={S.muted}>{shareMessage}</p>}
        </Card>
      )}

      <Card title="Report">
        <button type="button" style={S.secondary} onClick={() => void copyReport()}>Copy report</button>
        {copied && <span style={{ ...S.muted, marginLeft: 8 }}>Copied</span>}
        <pre style={S.pre}>{reportText(caps, result, picks, error)}</pre>
      </Card>
    </main>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={S.card}>
      <h2 style={S.h2}>{title}</h2>
      {children}
    </section>
  );
}

function FilePick({ label, accept, file, onChange, disabled }: { label: string; accept: string; file: File | null; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; disabled: boolean }) {
  return (
    <label style={S.pick}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      <input type="file" accept={accept} onChange={onChange} disabled={disabled} aria-label={label} />
      <span style={S.muted}>{file ? `${file.name} · ${formatBytes(file.size)}` : "Not chosen"}</span>
    </label>
  );
}

const S: Record<string, CSSProperties> = {
  page: { minHeight: "100vh", background: "#0b1428", color: "#e2e8f0", padding: "16px 14px 48px", fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "0 auto" },
  back: { color: "#94a3b8", textDecoration: "none", fontSize: 14 },
  h1: { fontSize: 22, margin: "10px 0 4px" },
  h2: { fontSize: 16, margin: "0 0 8px" },
  muted: { color: "#94a3b8", fontSize: 13, margin: "6px 0" },
  card: { background: "#111c36", border: "1px solid #1e2b4a", borderRadius: 12, padding: 14, marginTop: 14 },
  list: { margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, wordBreak: "break-word" },
  pick: { display: "flex", flexDirection: "column", gap: 4, padding: "8px 0", borderTop: "1px solid #1e2b4a" },
  primary: { background: "#16a34a", color: "#fff", border: 0, borderRadius: 10, padding: "12px 18px", fontSize: 16, fontWeight: 700 },
  secondary: { background: "#1e2b4a", color: "#e2e8f0", border: 0, borderRadius: 10, padding: "12px 18px", fontSize: 15 },
  row: { display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" },
  barOuter: { height: 10, background: "#1e2b4a", borderRadius: 5, overflow: "hidden" },
  barInner: { height: "100%", background: "#4ade80" },
  video: { width: "100%", maxHeight: "60vh", background: "#000", borderRadius: 8 },
  good: { color: "#4ade80" },
  bad: { color: "#ef4444", fontSize: 13 },
  pre: { whiteSpace: "pre-wrap", fontSize: 11, color: "#94a3b8", marginTop: 10, wordBreak: "break-word" },
};
