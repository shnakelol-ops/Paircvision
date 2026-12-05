import { useEffect, useRef, useState } from "react";

const TOUR_KEY = "paircvision_guided_tour_v1";

type TourStep = { icon: string; title: string; body: string };

const STEPS: TourStep[] = [
  {
    icon: "🏟",
    title: "Welcome to PáircVision",
    body: "A free coaching hub for Gaelic games. No sign-up needed: pick a tool and start.",
  },
  {
    icon: "🎨",
    title: "Plan — Tactical Slate",
    body: "Draw tactics, animate player movements and share your game plan.",
  },
  {
    icon: "🔬",
    title: "Capture & Understand — Event Stats",
    body: "Track scores, kickouts, turnovers and match performance. Half-time and full-time snapshots and match reports are built for you.",
  },
  {
    icon: "🥅",
    title: "Score Keeper",
    body: "Just need the score? Keep score during a match and share match updates.",
  },
  {
    icon: "📁",
    title: "Remember — Notes",
    body: "Keep your coaching ideas organised across your season.",
  },
  {
    icon: "💾",
    title: "Save, share and back up",
    body: "Your work is saved on this device only. Share boards, snapshots and reports when you are ready, and back up in Settings (⚙) under Backup & Restore. Clearing browser data removes saved work.",
  },
];

const TOTAL = STEPS.length;

export default function GuidedTour() {
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return !window.localStorage.getItem(TOUR_KEY);
  });
  const [stepIndex, setStepIndex] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (visible) nextRef.current?.focus();
  }, [visible, stepIndex]);

  if (!visible) return null;

  const step = STEPS[stepIndex];
  const isLast = stepIndex === TOTAL - 1;

  function dismiss() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TOUR_KEY, "seen");
    }
    setVisible(false);
  }

  function next() {
    if (isLast) {
      dismiss();
    } else {
      setStepIndex((i) => i + 1);
    }
  }

  return (
    <div style={S.backdrop}>
      <style>{TOUR_CSS}</style>
      <div className="pv-tour-card" style={S.card} role="dialog" aria-modal="true" aria-labelledby="pv-tour-title">
        <div className="pv-tour-dots" style={S.dots} aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} style={i === stepIndex ? S.dotActive : S.dot} />
          ))}
        </div>
        <span className="pv-tour-icon" style={S.icon} aria-hidden="true">{step.icon}</span>
        <h2 id="pv-tour-title" style={S.title}>{step.title}</h2>
        <p style={S.body}>{step.body}</p>
        <div style={S.row}>
          <button type="button" className="pv-tour-btn" style={S.skipBtn} onClick={dismiss}>
            Skip
          </button>
          <button type="button" ref={nextRef} className="pv-tour-btn" style={S.nextBtn} onClick={next}>
            {isLast ? "Done" : "Next"}
          </button>
        </div>
        <p className="pv-tour-counter" style={S.counter}>{stepIndex + 1} of {TOTAL}</p>
      </div>
    </div>
  );
}

// Landscape / short screens: tighter spacing, no icon, scrollable card so Skip and Next stay reachable.
const TOUR_CSS = `
.pv-tour-card { max-height: 100%; overflow-y: auto; box-sizing: border-box; }
.pv-tour-btn:focus-visible { outline: 2px solid #7CFF72; outline-offset: 2px; }
@media (max-height: 480px) {
  .pv-tour-card { padding: 14px 18px 12px !important; max-width: 480px !important; }
  .pv-tour-icon { display: none !important; }
  .pv-tour-dots { margin-bottom: 10px !important; }
}
`;

const S = {
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    background: "rgba(3,16,11,0.90)",
    backdropFilter: "blur(4px)",
    WebkitBackdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px 16px",
  } as React.CSSProperties,

  card: {
    width: "100%",
    maxWidth: "340px",
    borderRadius: "20px",
    border: "1px solid #275C3B",
    background: "linear-gradient(180deg, rgba(23,61,40,0.99) 0%, rgba(16,41,27,0.99) 100%)",
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 24px 56px rgba(0,0,0,0.56)",
    padding: "24px 20px 18px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  } as React.CSSProperties,

  dots: {
    display: "flex",
    gap: "6px",
    marginBottom: "20px",
  } as React.CSSProperties,

  dot: {
    width: "7px",
    height: "7px",
    borderRadius: "999px",
    background: "rgba(255,255,255,0.15)",
    transition: "width 0.2s, background 0.2s",
    flexShrink: 0,
  } as React.CSSProperties,

  dotActive: {
    width: "22px",
    height: "7px",
    borderRadius: "999px",
    background: "#7CFF72",
    transition: "width 0.2s, background 0.2s",
    flexShrink: 0,
  } as React.CSSProperties,

  icon: {
    fontSize: "40px",
    lineHeight: "1",
    marginBottom: "14px",
    display: "block",
  } as React.CSSProperties,

  title: {
    margin: "0 0 10px",
    fontSize: "19px",
    fontWeight: 760,
    color: "#F1F7F0",
    textAlign: "center",
    lineHeight: "1.2",
    letterSpacing: "0.01em",
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  } as React.CSSProperties,

  body: {
    margin: "0 0 20px",
    fontSize: "14px",
    color: "#C3D1CA",
    textAlign: "center",
    lineHeight: "1.52",
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  } as React.CSSProperties,

  row: {
    display: "flex",
    width: "100%",
    gap: "10px",
  } as React.CSSProperties,

  skipBtn: {
    borderRadius: "12px",
    border: "1px solid #275C3B",
    padding: "0 18px",
    minHeight: "48px",
    minWidth: "48px",
    fontSize: "14px",
    fontWeight: 650,
    cursor: "pointer",
    lineHeight: "1",
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    background: "rgba(16,41,27,0.84)",
    color: "#C3D1CA",
    flexShrink: 0,
  } as React.CSSProperties,

  nextBtn: {
    flex: 1,
    borderRadius: "12px",
    border: "1px solid #275C3B",
    padding: "0 18px",
    minHeight: "48px",
    minWidth: "48px",
    fontSize: "14px",
    fontWeight: 650,
    cursor: "pointer",
    lineHeight: "1",
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    background: "linear-gradient(180deg, rgba(34,197,94,0.36) 0%, rgba(27,74,48,0.95) 100%)",
    boxShadow: "0 0 0 1px rgba(124,255,114,0.14), 0 0 14px rgba(124,255,114,0.28)",
    color: "#F1F7F0",
  } as React.CSSProperties,

  counter: {
    margin: "12px 0 0",
    fontSize: "12px",
    color: "#A9B8B1",
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  } as React.CSSProperties,
};
