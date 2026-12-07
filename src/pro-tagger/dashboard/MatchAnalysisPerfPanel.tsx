/**
 * MatchAnalysisPerfPanel.tsx — the temporary ?perf=1 panel. It owns its own state, so updating it never
 * re-renders the Match Analysis screen; it is collapsed by default and does nothing while collapsed
 * beyond holding a counter.
 */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { perfReport, perfSubscribe, perfSinceTap } from "./matchAnalysisPerf";

export function MatchAnalysisPerfPanel() {
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(0);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const area = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => perfSubscribe(() => setRev((n) => n + 1)), []);

  const copy = async () => {
    const text = perfReport();
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ok");
    } catch {
      try {
        setOpen(true);
        const el = area.current;
        if (el) {
          el.focus();
          el.select();
          setCopied(document.execCommand("copy") ? "ok" : "fail");
        } else setCopied("fail");
      } catch {
        setCopied("fail");
      }
    }
  };

  void rev;
  return (
    <div style={P.wrap}>
      <div style={P.bar}>
        <button style={P.chip} onClick={() => setOpen((o) => !o)}>
          Perf {perfSinceTap() === null ? "" : `· ${perfSinceTap()} ms`} {open ? "▾" : "▸"}
        </button>
        <button style={P.chip} onClick={copy}>Copy Diagnostics</button>
        {copied && <span style={P.msg}>{copied === "ok" ? "Copied" : "Copy failed — select the text below"}</span>}
      </div>
      {open && <textarea ref={area} readOnly value={perfReport()} style={P.text} />}
    </div>
  );
}

const P: Record<string, CSSProperties> = {
  wrap: { position: "fixed", left: 6, right: 6, bottom: 96, zIndex: 1200, display: "flex", flexDirection: "column", gap: 4, pointerEvents: "none" },
  bar: { display: "flex", gap: 6, alignItems: "center", pointerEvents: "auto" },
  chip: { background: "rgba(13,26,43,0.92)", border: "1px solid #2a4a66", color: "#dce8f4", fontSize: 12, fontWeight: 700, borderRadius: 8, padding: "6px 10px", minHeight: 36 },
  msg: { color: "#9fe0b0", fontSize: 12, fontWeight: 700 },
  text: { pointerEvents: "auto", height: 240, background: "rgba(6,11,22,0.96)", color: "#cbd5e1", border: "1px solid #2a4a66", borderRadius: 8, fontSize: 10, fontFamily: "monospace", padding: 6 },
};
