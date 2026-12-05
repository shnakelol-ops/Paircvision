#!/bin/bash
cd /tmp/claude-0/s/741413362118/scratchpad/audit/lab/event-stats
export FONTCONFIG_FILE=$PWD/browser/fonts.conf
m=$1; run=${2:-$1}
for source in saved live; do
  store=runs/$run/state/final.json; extra=""
  if [ $source = live ]; then store=runs/$run/state/HT.json; extra="--live"; fi
  out=runs/$run-png-$source
  rm -rf $out
  node scripts/run-export-png-probe.mjs $store $out http://localhost:5199 $extra > ../../../reg/png-$run-$source.log 2>&1; echo "probe exit $?" >> ../../../reg/png-$run-$source.log
  ledger=expected-authoritative/ledger-$m.json
  [ $source = live ] && [ -f expected-authoritative/ledger-$m-live.json ] && ledger=expected-authoritative/ledger-$m-live.json
  node scripts/compare-exports.mjs $out/state/png-exports.json fixtures/match-$m.json $ledger $out/state/export-compare.json >> ../../../reg/png-$run-$source.log 2>&1; echo "compare exit $?" >> ../../../reg/png-$run-$source.log
done
