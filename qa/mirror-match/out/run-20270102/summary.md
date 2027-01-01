# Mirror Match — report only

Commit: 720884af904d046864093f2969abe34d96f4aa8a
Seed: 20270102 · 1000 generated matches · 997 distinct inputs
Mutation detection: 5/5

| Rule | Checks | Failing checks |
|---|---:|---:|
| SAME_METRIC | 317709 | 7112 |
| MIRROR | 9000 | 44 |
| BUCKETS | 96992 | 0 |
| SCORING | 119709 | 0 |
| UNKNOWN | 3861 | 2869 |

## Findings (grouped by assertion, not independent root causes)

### 1. current.shareCard.restartShareLabel — current-capture
SAME_METRIC · FULL/FOR · 0 events · 502 failing checks
Expected: `"—"`
Actual: `"0%"`
Source: `src/stats/reporting/teamStatsViews.ts` · seed/path: `20270102/4:0:0:0`

### 2. legacy.live.turnovers — legacy-compatible
SAME_METRIC · FULL/FOR · 3 events · 2573 failing checks
Expected: `1`
Actual: `0`
Source: `src/pro-tagger/ProTaggerLiveScreen.tsx` · seed/path: `20270102/0:0:0:0:1:0:1:1:2:2:2:2:2:2`

### 3. legacy.territory.turnovers — legacy-compatible
SAME_METRIC · FULL · 3 events · 2573 failing checks
Expected: `[1,0]`
Actual: `[0,0]`
Source: `src/stats/reviewPdfExport.ts` · seed/path: `20270102/0:0:0:0:1:0:1:1:2:2:2:2:2:2`

### 4. legacy.pdf.damageConceded — legacy-compatible
SAME_METRIC · FULL/FOR · 4 events · 962 failing checks
Expected: `"1 (100%)"`
Actual: `"0"`
Source: `src/stats/reviewPdfExport.ts` · seed/path: `20270102/0:0:0:0:1:0:1:1:3:3:3:3:3:3`

### 5. legacy.shareCard.restartShareLabel — legacy-compatible
SAME_METRIC · FULL/FOR · 0 events · 502 failing checks
Expected: `"—"`
Actual: `"0%"`
Source: `src/stats/reporting/teamStatsViews.ts` · seed/path: `20270102/4:0:0:0`

### 6. unknown.quickTurnover — schema-limitation
UNKNOWN · FULL/OPP · 4 events · 962 failing checks
Expected: `"not recorded"`
Actual: `0`
Source: `src/pro-tagger/QuickReviewPage1.tsx` · seed/path: `20270102/0:0:0:0:1:0:1:1:3:3:3:3:3:3`

### 7. unknown.turnovers — schema-limitation
UNKNOWN · FULL/OPP · 4 events · 962 failing checks
Expected: `"not recorded"`
Actual: `"0"`
Source: `src/pro-tagger/dashboard/htFtDashboardView.ts` · seed/path: `20270102/0:0:0:0:1:0:1:1:3:3:3:3:3:3`

### 8. unknown.turnoverOutcome — schema-limitation
UNKNOWN · FULL/OPP · 4 events · 945 failing checks
Expected: `"not recorded"`
Actual: `"0"`
Source: `src/outcome-insights/outcomeInsightsModel.ts` · seed/path: `20270102/0:0:0:0:1:0:1:1:3:3:3:3:3:3`

### 9. mirror.roundedShare — contract-conflict
MIRROR · FULL · 19 events · 44 failing checks
Expected: `[38,62]`
Actual: `[37,63]`
Source: `src/stats/reporting/splitPercentages.ts` · seed/path: `20270102/2:0:2:2:2:2:6:5:5:5:8:8:9:9:12:12:12:15:15:16:16:16:19:19:19:19:19:21:23:22:22:22:24:24:24`

No fixes applied. Shrunk examples are local minima within the generator, not proofs of global minimality. Report models and instrumented text only; not visual rendering. Schema and contract findings are not confirmed ordinary capture defects.
