#!/bin/bash
# usage: suite.sh <fixtureId> <runKey> [env...]
cd /tmp/claude-0/s/741413362118/scratchpad/audit/lab/event-stats
id=$1; key=$2
rm -rf runs/$key
node scripts/run-match.mjs fixtures/match-$id.json runs/$key http://localhost:5199 > ../../../reg/run-$key.log 2>&1; echo "run-match exit $?" >> ../../../reg/run-$key.log
node scripts/verify-events.mjs $id runs/$key results/verify-$key.json >> ../../../reg/run-$key.log 2>&1; echo "verify exit $?" >> ../../../reg/run-$key.log
suffix=${key#$id}
EXPECTED_DIR=expected-authoritative RUN_DIR=runs/$key RESULTS_SUFFIX=$suffix node scripts/compare.mjs $id >> ../../../reg/run-$key.log 2>&1; echo "compare exit $?" >> ../../../reg/run-$key.log
