## Event Stats browser laboratory — ✅ PASS

Matches A, B, C, D, E, F through the real UI, persistence probes, constructed tests, PDF files. 637 results: 627 pass, 10 not passing (0 unclassified, 0 blocking).

| Step | Seconds | Result |
|---|---:|---|
| Match A: real-UI capture, PDFs, save, Review, reopen | 67.4 | ok |
| Match A: stored events vs fixture | 0.1 | ok |
| Match A: UI and PDF text vs expected ledgers | 0.2 | ok |
| Match B: real-UI capture, PDFs, save, Review, reopen | 135.5 | ok |
| Match B: stored events vs fixture | 0 | ok |
| Match B: UI and PDF text vs expected ledgers | 0.2 | ok |
| Match C: real-UI capture, PDFs, save, Review, reopen | 79 | ok |
| Match C: stored events vs fixture | 0 | ok |
| Match C: UI and PDF text vs expected ledgers | 0.1 | ok |
| Match D: real-UI capture, PDFs, save, Review, reopen | 61.6 | ok |
| Match D: stored events vs fixture | 0 | ok |
| Match D: UI and PDF text vs expected ledgers | 0.1 | ok |
| Match E: real-UI capture, PDFs, save, Review, reopen | 92.4 | ok |
| Match E: stored events vs fixture | 0 | ok |
| Match E: UI and PDF text vs expected ledgers | 0.2 | ok |
| Match F: real-UI capture, PDFs, save, Review, reopen | 92.6 | ok |
| Match F: stored events vs fixture | 0 | ok |
| Match F: UI and PDF text vs expected ledgers | 0.2 | ok |
| Match A-offline: entirely OFFLINE (service worker): install, capture, close/reopen, reload, HT/FT, PDFs, save, reopen | 70.3 | ok |
| Match A-offline: stored events vs fixture | 0 | ok |
| Match A-offline: UI and PDF text vs expected ledgers | 0.2 | ok |
| Persistence probe p0 | 61 | ok |
| Persistence probe sp | 6.9 | ok |
| Persistence probe final | 11.6 | ok |
| Constructed: legacy-format import of match A | 5 | ok |
| Constructed: legacy import vs expected | 0 | ok |
| Constructed: hurling Review Edit probe (copy of match C) | 4.8 | ok |
| Constructed: camogie sideline scoring probe (live capture + copy of match F) | 19.4 | ok |
| Constructed: Ladies Football sin-bin timing probe (live player status) | 133 | ok |
| Cross-sport: four sports created back to back in one browser profile | 11.1 | ok |

- **Match A** — UI/PDF comparison: 622 pass, 0 fail, 0 missing, 22 unverified, 3 limitation (of 647)
- **Match B** — UI/PDF comparison: 1052 pass, 0 fail, 0 missing, 44 unverified, 8 limitation (of 1104)
- **Match C** — UI/PDF comparison: 631 pass, 0 fail, 0 missing, 22 unverified, 4 limitation (of 657)
- **Match D** — UI/PDF comparison: 990 pass, 5 fail, 0 missing, 38 unverified, 4 limitation (of 1037)
- **Match E** — UI/PDF comparison: 1027 pass, 0 fail, 0 missing, 38 unverified, 0 limitation (of 1065)
- **Match F** — UI/PDF comparison: 1078 pass, 0 fail, 0 missing, 44 unverified, 0 limitation (of 1122)
- **Match A-offline** — UI/PDF comparison: 622 pass, 0 fail, 0 missing, 22 unverified, 3 limitation (of 647)

### Registered findings seen in this run

| Id | Kind | Finding | Occurrences (direct + downstream) | Blocks the run |
|---|---|---|---:|---|
| BL-L1 | live-not-supported | Match D: a player of the team that LOST a restart (D-005 home #1, D-029 away #1) | 10 | no |

Full results: `lab/event-stats/out/browser-report.json` (uploaded with the PDFs as the run's artifact).
