#!/usr/bin/env bash
# run-trials.sh — PDF visual readability EXPERIMENT: export every trial.
#
#   lab/pdf-readability/tools/run-trials.sh <outDir> [baseUrl]
#
# Needs a production build being served (vite preview, as the Event Stats
# laboratory does) and the laboratory font environment (Roboto). Exports the
# full and sparse fixtures in the baseline and both theme layers, then three
# capture-free timing runs of each.
set -euo pipefail
OUT=${1:?outDir}; BASE=${2:-http://localhost:5199}
HERE=$(cd "$(dirname "$0")/.." && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
export FONTCONFIG_FILE=${FONTCONFIG_FILE:-$ROOT/lab/event-stats/browser/fonts.conf}
for fx in full sparse; do
  for theme in baseline refined-dark professional-light; do
    node "$HERE/tools/export-trial.mjs" "$HERE/fixtures/match-A-$fx.saved.json" "$OUT/$fx" "$theme" "$BASE"
  done
done
for theme in baseline refined-dark professional-light; do
  for i in 1 2 3; do
    PV_NOCAPTURE=1 node "$HERE/tools/export-trial.mjs" "$HERE/fixtures/match-A-full.saved.json" "$OUT/timing-$i" "$theme" "$BASE"
  done
done
