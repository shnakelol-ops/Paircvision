import { useMemo, useState } from "react";
import { loadAllBoards } from "../../features/quickboard/storage/quickboard-storage";
import { listScenarios } from "../../features/vision-tactics/tacticalPlayStorage";
import { resolveBoardStorageNamespace } from "../../pages/tacticalSlateSurface";
import { DEMO_REPLAY_ROUTINES } from "./demoRoutines";
import Replay3DViewer from "./Replay3DViewer";
import { build30PlayerSlateBenchmarkBoard } from "./slateTimelineAdapter";
import type { Replay3DSource } from "./types";

type RoutineEntry = {
  id: string;
  label: string;
  source: Replay3DSource;
};

export default function Replay3DStandalonePage() {
  const entries = useMemo<RoutineEntry[]>(() => {
    const out: RoutineEntry[] = [];

    // 1. Saved multi-phase Tactical Slate boards (read-only)
    const namespaces: Array<{ sport: "gaelic" | "hurling"; ns: string }> = [
      { sport: "gaelic", ns: resolveBoardStorageNamespace("gaelic", "pitch") },
      { sport: "gaelic", ns: resolveBoardStorageNamespace("gaelic", "tacticalBoard") },
      { sport: "gaelic", ns: resolveBoardStorageNamespace("gaelic", "training") },
      { sport: "hurling", ns: resolveBoardStorageNamespace("hurling", "pitch") },
    ];
    const seenBoardIds = new Set<string>();
    for (const { sport, ns } of namespaces) {
      for (const b of loadAllBoards(ns)) {
        if (seenBoardIds.has(b.id)) continue;
        seenBoardIds.add(b.id);
        out.push({
          id: `slate-${b.id}`,
          label: `Slate Board: ${b.name}`,
          source: {
            sourceKind: "tactical-slate",
            routineName: b.name,
            sport,
            boardState: b.boardState,
          },
        });
      }
    }

    // 2. Built-in 30-player (15v15) Multi-Phase Tactical Slate Benchmark
    out.push({
      id: "slate-bench-30",
      label: "Slate 15v15 (30p): Multi-Phase Kickout → Score",
      source: {
        sourceKind: "tactical-slate",
        routineName: "Multi-Phase Slate (30 Players · 15v15)",
        sport: "gaelic",
        boardState: build30PlayerSlateBenchmarkBoard(),
      },
    });

    // 3. Saved Tactical Sequence routines (read-only)
    for (const sc of listScenarios()) {
      out.push({
        id: `seq-${sc.id}`,
        label: `Sequence: ${sc.name}`,
        source: {
          sourceKind: "tactical-sequence",
          routineName: sc.name,
          sport: "gaelic",
          tokens: sc.tokens,
          routes: sc.routes,
          ballState: sc.ballState,
          passEvents: sc.passEvents,
          shotEvents: sc.shotEvents,
          zones: sc.zones ?? [],
          trainingItems: sc.items ?? [],
          drawings: sc.drawings ?? [],
        },
      });
    }

    // 4. Built-in 15-player GAA demos
    DEMO_REPLAY_ROUTINES.forEach((demo, idx) => {
      out.push({
        id: `demo-${idx}`,
        label: `Demo (${demo.tokens.length}p): ${demo.routineName}`,
        source: {
          sourceKind: "tactical-sequence",
          ...demo,
        },
      });
    });

    return out;
  }, []);

  const [selectedId, setSelectedId] = useState<string>(() => entries[0]?.id ?? "slate-bench-30");
  const current = entries.find((e) => e.id === selectedId) ?? entries[0]!;

  return (
    <Replay3DViewer
      snapshot={current.source}
      routinePicker={{
        options: entries.map((e) => ({ id: e.id, label: e.label })),
        selectedId: current.id,
        onSelect: setSelectedId,
      }}
      closeLabel="Open Slate"
      onClose={() => {
        window.location.href = "/vision-board";
      }}
    />
  );
}
