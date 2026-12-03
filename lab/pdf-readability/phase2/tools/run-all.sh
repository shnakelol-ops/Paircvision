#!/usr/bin/env bash
# run-all.sh — Phase 2 (EXPERIMENT): production exports + trial pages for every named fixture.
#   lab/pdf-readability/phase2/tools/run-all.sh <outDir> [font=inter]
# Needs: `vite preview` of a production build on :5199 and the Vite DEV server on :5300, both
# from the repository root; Roboto installed (see ../README.md).
set -euo pipefail
OUT=${1:?outDir}; FONT=${2:-inter}
HERE=$(cd "$(dirname "$0")/../.." && pwd)        # lab/pdf-readability
ROOT=$(cd "$HERE/../.." && pwd)
export FONTCONFIG_FILE=${FONTCONFIG_FILE:-$ROOT/lab/event-stats/browser/fonts.conf}
for fx in A B; do
  SAVED="$HERE/fixtures/match-$fx-names.saved.json"
  for theme in baseline professional-light; do
    node "$HERE/tools/export-trial.mjs" "$SAVED" "$OUT/$fx/production" "$theme" http://localhost:5199
  done
  node "$HERE/phase2/tools/run-phase2.mjs" "$SAVED" "$OUT/$fx/production/baseline/ledger.json" "$OUT/$fx/trials" "$FONT" http://localhost:5300
done
