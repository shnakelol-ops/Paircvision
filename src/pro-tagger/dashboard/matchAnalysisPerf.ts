/**
 * matchAnalysisPerf.ts — TEMPORARY opt-in timing diagnostics for Match Analysis.
 *
 * Off by default. Active only when the page URL carries ?perf=1. Timings are kept in a small in-memory
 * list on this device, shown in an on-screen panel and copied by the coach with one tap. Nothing is sent
 * anywhere, stored, or persisted, and when disabled every function here returns immediately.
 */

export type PerfEntry = { at: number; label: string; ms?: number; note?: string };

const entries: PerfEntry[] = [];
const listeners = new Set<() => void>();
let tapAt: number | null = null;

export function perfEnabled(): boolean {
  try {
    return typeof location !== "undefined" && new URLSearchParams(location.search).get("perf") === "1";
  } catch {
    return false;
  }
}

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
const emit = (): void => listeners.forEach((l) => l());

/** Called when the coach taps Match Analysis; starts a fresh report. */
export function perfMarkTap(): void {
  if (!perfEnabled()) return;
  entries.length = 0;
  tapAt = now();
  entries.push({ at: tapAt, label: "tap: Match Analysis" });
  emit();
}

export function perfSinceTap(): number | null {
  return tapAt === null ? null : Math.round(now() - tapAt);
}

export function perfRecord(label: string, ms?: number, note?: string): void {
  if (!perfEnabled()) return;
  entries.push({ at: now(), label, ms: ms === undefined ? undefined : Math.round(ms * 10) / 10, note });
  emit();
}

export function perfSubscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function perfEntries(): readonly PerfEntry[] {
  return entries;
}

export function perfReport(): string {
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const head = [
    "PáircVision Match Analysis timing report",
    `UA: ${nav?.userAgent ?? "n/a"}`,
    `Screen: ${typeof screen !== "undefined" ? `${screen.width}x${screen.height}` : "n/a"} · viewport ${typeof innerWidth !== "undefined" ? `${innerWidth}x${innerHeight}` : "n/a"} · dpr ${typeof devicePixelRatio !== "undefined" ? devicePixelRatio : "n/a"}`,
    `Cores: ${nav?.hardwareConcurrency ?? "n/a"} · memory GB: ${nav?.deviceMemory ?? "n/a"}`,
    "",
    "t = ms since the Match Analysis tap; (x) = duration of that step",
  ];
  const base = tapAt ?? entries[0]?.at ?? 0;
  const lines = entries.map((e) => {
    const t = `t=${String(Math.round(e.at - base)).padStart(6)}`;
    return `${t}  ${e.label}${e.ms !== undefined ? `  (${e.ms} ms)` : ""}${e.note ? `  — ${e.note}` : ""}`;
  });
  return [...head, ...lines].join("\n");
}

/** Wrap a document so canvases created through it time their PNG encode (toBlob). */
export function perfDocument(onEncode: (ms: number) => void): Document {
  return new Proxy(document, {
    get(target, prop) {
      if (prop === "createElement") {
        return (tag: string, opts?: ElementCreationOptions) => {
          const el = target.createElement(tag, opts);
          if (tag === "canvas") {
            const canvas = el as HTMLCanvasElement;
            const orig = canvas.toBlob.bind(canvas);
            canvas.toBlob = (cb: BlobCallback, type?: string, quality?: unknown) => {
              const t0 = now();
              orig((b) => {
                onEncode(now() - t0);
                cb(b);
              }, type, quality as number | undefined);
            };
          }
          return el;
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  }) as Document;
}

export const perfNow = now;

/** JS heap in use, where the browser exposes it (Chromium: performance.memory). Empty text when off or unsupported. */
export function perfHeapNote(): string {
  if (!perfEnabled()) return "";
  const mem = (typeof performance !== "undefined" ? (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory : undefined);
  return mem && typeof mem.usedJSHeapSize === "number" ? `heap ${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB` : "heap n/a (not exposed by this browser)";
}
