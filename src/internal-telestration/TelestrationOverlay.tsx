import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mountTelestrationEditor, type TelestrationEditor } from "./editor/editor";
import { captureFrameReliably, FrameCaptureError } from "./frame-capture";
import { captureReports, formatCaptureReports } from "./capture-diagnostics";
import { clearDraft, draftKey, loadDraft, saveDraft } from "./drafts";
import { safeFilename } from "../internal-match-clipper/clip-files";
import { formatClock } from "../internal-match-clipper/timestamp-parse";

export interface TelestrationOverlayProps {
  /** The Match Clipper player. It is paused, read once for the frame, and otherwise never touched (position, speed, audio stay as they are). */
  video: HTMLVideoElement;
  /** Stable id of the opened match video (name + size), used to key in-session drafts. */
  sourceId: string;
  sourceName: string;
  onClose: () => void;
}

const layer: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 2147483001, display: "grid", placeItems: "center", background: "rgba(0,0,0,.72)", fontFamily: "Inter,system-ui,sans-serif" };
const card: React.CSSProperties = { width: "min(92vw,380px)", background: "#06150F", border: "1px solid #275C3B", borderRadius: 16, padding: 16, color: "#F1F7F0", display: "grid", gap: 10 };
const btn = (primary = false, danger = false): React.CSSProperties => ({ minHeight: 46, borderRadius: 12, border: primary ? 0 : "1px solid #275C3B", background: primary ? "#7CFF72" : danger ? "#7f1d1d" : "transparent", color: primary ? "#03100B" : "#F1F7F0", fontWeight: 700, fontSize: 15, padding: "0 14px" });

export function exportFileName(sourceName: string, time: number): string {
  const base = safeFilename(sourceName.replace(/\.[^.]+$/, "")) || "match";
  return `${base} ${formatClock(time).replace(/:/g, "-")} telestration.png`;
}

export default function TelestrationOverlay({ video, sourceId, sourceName, onClose }: TelestrationOverlayProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<TelestrationEditor | null>(null);
  const meta = useRef({ key: "", time: 0 });
  const closing = useRef(false);
  const pushed = useRef(false);
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  const [error, setError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  // The moment the coach paused at. Fixed for the life of this overlay so retries and recovery seeks always return to it.
  const requested = useRef<number>(video.currentTime);
  const [confirm, setConfirm] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const confirmRef = useRef(false); confirmRef.current = confirm;

  const finish = useCallback((keepDraft: boolean) => {
    if (closing.current) return; closing.current = true;
    const ed = editor.current, { key } = meta.current;
    if (ed) { const doc = ed.getDoc(); if (keepDraft && doc.items.length) saveDraft(key, doc); else clearDraft(key); ed.destroy(); editor.current = null; }
    if (pushed.current) { pushed.current = false; window.history.back(); }
    onCloseRef.current();
  }, []);

  const requestClose = useCallback(() => {
    const ed = editor.current;
    if (!ed) { finish(false); return; }
    if (ed.isDirty()) setConfirm(true); else finish(true);
  }, [finish]);

  // Capture (bounded retries), validate, then mount. A failed or blank capture never opens the editor.
  useEffect(() => {
    const el = host.current; if (!el) return;
    const ac = new AbortController(); let ed: TelestrationEditor | null = null;
    setError(null); setCapturing(true); setCopyMsg(null);
    captureFrameReliably(video, { time: requested.current, signal: ac.signal }).then((frame) => {
      if (ac.signal.aborted) { frame.canvas.width = 0; frame.canvas.height = 0; return; }
      try {
        const key = draftKey(sourceId, frame.time); meta.current = { key, time: frame.time };
        ed = mountTelestrationEditor(el, {
          fileName: exportFileName(sourceName, frame.time),
          onRequestClose: requestClose,
          onDirtyChange: setDirty,
          exposeTestApi: new URLSearchParams(window.location.search).has("teletest"),
        });
        editor.current = ed;
        const draft = loadDraft(key);
        const info = ed.loadFrame(frame.canvas, draft);
        frame.canvas.width = 0; frame.canvas.height = 0;   // the editor holds its own copy
        setCapturing(false);
        if (draft) setNotice("Restored your annotations for this frame.");
        else if (info.scaled) setNotice(`Frame is ${info.sourceWidth}×${info.sourceHeight}; edited at ${info.width}×${info.height}.`);
      } catch { ed?.destroy(); editor.current = null; setCapturing(false); setError("Couldn't open the editor for this frame. Your position and clips are untouched."); }
    }, (e: unknown) => {
      if (ac.signal.aborted) return;
      setCapturing(false); setError(e instanceof FrameCaptureError ? e.message : "Couldn't capture this frame.");
    });
    return () => { ac.abort(); editor.current?.destroy(); editor.current = null; };
  }, [video, sourceId, sourceName, requestClose, attempt]);

  const copyDiagnostics = useCallback(async () => {
    const text = `PáircVision telestration capture diagnostics\n${formatCaptureReports(captureReports().slice(-3))}`;
    try { await navigator.clipboard.writeText(text); setCopyMsg("Diagnostics copied."); }
    catch { setCopyMsg("Couldn't copy automatically — use Copy diagnostics in the Match Clipper Diagnostics panel."); }
  }, []);

  // Back button / swipe-back must not silently drop annotations.
  useEffect(() => {
    if (!(window.history.state && (window.history.state as { telestration?: boolean }).telestration)) window.history.pushState({ telestration: true }, "");
    pushed.current = true;
    const onPop = () => {
      if (closing.current) return;
      pushed.current = false;                       // the browser already popped our entry
      const ed = editor.current;
      if (ed?.isDirty()) { window.history.pushState({ telestration: true }, ""); pushed.current = true; setConfirm(true); }
      else finish(true);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [finish]);

  // Reload / tab close with unsaved annotations.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4200); return () => clearTimeout(t); }, [notice]);

  return createPortal(
    <>
      <div ref={host} data-testid="telestration-host" />
      {notice && !confirm && !error && !capturing && <div role="status" data-testid="telestration-notice" style={{ position: "fixed", left: "50%", bottom: 76, transform: "translateX(-50%)", zIndex: 2147483002, background: "#7CFF72", color: "#03100B", fontWeight: 700, fontSize: 13, padding: "8px 14px", borderRadius: 14, maxWidth: "90vw", textAlign: "center" }}>{notice}</div>}
      {capturing && !error && <div role="status" data-testid="telestration-capturing" style={{ position: "fixed", inset: 0, zIndex: 2147483001, display: "grid", placeItems: "center", background: "rgba(0,0,0,.45)", color: "#F1F7F0", fontWeight: 700, fontFamily: "Inter,system-ui,sans-serif" }}>Capturing the frame…</div>}
      {error && (
        <div style={layer} role="alertdialog" aria-label="Telestration unavailable" data-testid="telestration-error">
          <div style={card}><p style={{ margin: 0, fontWeight: 700 }}>Couldn't capture this frame</p><p style={{ margin: 0, fontSize: 14, color: "#cfe3d4" }}>{error}</p>
            <button type="button" style={btn(true)} data-testid="tele-retry" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            <button type="button" style={btn()} data-testid="tele-copy-diagnostics" onClick={() => void copyDiagnostics()}>Copy diagnostics</button>
            {copyMsg && <p role="status" style={{ margin: 0, fontSize: 13, color: "#cfe3d4" }}>{copyMsg}</p>}
            <button type="button" style={btn()} data-testid="tele-back" onClick={() => finish(false)}>Back to the video</button></div>
        </div>
      )}
      {confirm && (
        <div style={layer} role="alertdialog" aria-label="Unsaved annotations" data-testid="telestration-confirm">
          <div style={card}>
            <p style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>You have unsaved annotations</p>
            <p style={{ margin: 0, fontSize: 14, color: "#cfe3d4" }}>Keep them as a draft for this frame (until you reload the page), export a PNG first, or discard them.</p>
            <button type="button" style={btn(true)} onClick={() => setConfirm(false)} data-testid="tele-keep-editing">Keep editing</button>
            <button type="button" style={btn()} onClick={() => { setConfirm(false); editor.current?.requestExport(); }} data-testid="tele-export-first">Export PNG first</button>
            <button type="button" style={btn()} onClick={() => finish(true)} data-testid="tele-keep-draft">Close and keep draft</button>
            <button type="button" style={btn(false, true)} onClick={() => finish(false)} data-testid="tele-discard">Discard annotations</button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
