#!/bin/bash
cd /tmp/claude-0/s/741413362118/scratchpad/audit/lab/event-stats
rm -rf runs/I-offline
OFFLINE_SERVE_ROOT=/tmp/claude-0/s/741413362118/scratchpad/audit OFFLINE_PORT=5299 OFFLINE_PLAN=/tmp/claude-0/s/741413362118/scratchpad/gen/offline-plan-I.json node scripts/run-match.mjs fixtures/match-I.json runs/I-offline http://localhost:5199 > ../../../reg/run-I-offline.log 2>&1; echo "run-match exit $?" >> ../../../reg/run-I-offline.log
node scripts/verify-events.mjs I runs/I-offline results/verify-I-offline.json >> ../../../reg/run-I-offline.log 2>&1; echo "verify exit $?" >> ../../../reg/run-I-offline.log
EXPECTED_DIR=expected-authoritative RUN_DIR=runs/I-offline RESULTS_SUFFIX=-offline node scripts/compare.mjs I >> ../../../reg/run-I-offline.log 2>&1; echo "compare exit $?" >> ../../../reg/run-I-offline.log
