import { useMemo, useState } from "react";
import { listScenarios } from "../../features/vision-tactics/tacticalPlayStorage";
import { DEMO_REPLAY_ROUTINES } from "./demoRoutines";
import Replay3DViewer from "./Replay3DViewer";
import type { Replay3DSnapshot } from "./types";

type RoutineEntry = {
  id: string;
  label: string;
  snapshot: Replay3DSnapshot;
};

export default function Replay3DStandalonePage() {
  const entries = useMemo<RoutineEntry[]>(() => {
    const saved = listScenarios().map<RoutineEntry>((sc) => ({
      id: `saved-${sc.id}`,
      label: `Saved Slate: ${sc.name}`,
      snapshot: {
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
    }));

    const demos = DEMO_REPLAY_ROUTINES.map<RoutineEntry>((demo, idx) => ({
      id: `demo-${idx}`,
      label: `Demo: ${demo.routineName}`,
      snapshot: demo,
    }));

    return [...saved, ...demos];
  }, []);

  const [selectedId, setSelectedId] = useState<string>(() => entries[0]?.id ?? "demo-0");
  const current = entries.find((e) => e.id === selectedId) ?? entries[0]!;

  return (
    <Replay3DViewer
      snapshot={current.snapshot}
      routinePicker={{
        options: entries.map((e) => ({ id: e.id, label: e.label })),
        selectedId: current.id,
        onSelect: setSelectedId,
      }}
      onClose={() => {
        window.location.href = "/vision-tactics/play";
      }}
    />
  );
}
