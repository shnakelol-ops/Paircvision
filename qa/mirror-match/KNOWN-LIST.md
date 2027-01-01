# Proposed known-failure list — NOT APPROVED

Every `approvedBy` in `known.ts` is `null`, so a normal run ends **FAILED: known failures awaiting founder approval**.
`MM_ACCEPT_PROPOSED=1` is a preview only.

In the default (current-format) scope:

| Ref | Kind | What is accepted if approved | Exactly which failure matches | Change since Stage 2 |
|---|---|---|---|---|
| D3 | Defect | A percentage shown where there is nothing to divide by | Expected "—", app shows "0%" (restart share, origin rates, conversion rate); target efficiency expected none, app gives 0 | **Wider**: turnover, conversion and target figures added |
| N1 | Defect | Turnover Chain page has no Overcarried row | Method rows total less than turnovers won. A second check requires the shortfall to equal the Overcarried count | **New** |
| D4 | Defect | Away restart share is 100 minus home | Away value exactly 1 below its own rounded figure | Same |
| C1 | Conflict | Chain page shows "—" for away turnover damage | Both away cells "—" | Same |
| C2 | Conflict | "Overcarried / Stripped" means two things | Any difference between the two labels (each side is checked on its own) | Same |
| C3 | Conflict | Restart-origin score definition | App value at or below the reference | Same |
| C4 | Conflict | Rounded share pairs depend on team order | Each within 1 | Same |
| S1 | Limitation | Untracked turnovers read as zero | Shows 0 | Same |

Only with `MM_SCOPE=all`: D1, D2 (older-format defects) and H1 (robustness), unchanged.

Loose matches to weigh before approving: C2 and C3.
