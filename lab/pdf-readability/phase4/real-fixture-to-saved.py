"""real-fixture-to-saved.py — wrap a real Pro Tagger export fixture as a saved-match store (EXPERIMENT).

    python3 real-fixture-to-saved.py <src/stats/reporting/fixtures/x.json> <out.saved.json>

Events, squads, teams and sport are copied unchanged; only the envelope fields a saved
match needs (id, timestamps, restore context, live state) and per-event field aliases the
saved format carries (type = kind, x/y = nx/ny, matchTimeSeconds = matchClockSeconds) are added.
Player names stay absent, as in the anonymised source.
"""
import json, sys
src, out = sys.argv[1:3]
d = json.load(open(src))
ev = []
for i, e in enumerate(d["events"]):
    e = dict(e)
    e.setdefault("type", e["kind"]); e.setdefault("x", e.get("nx")); e.setdefault("y", e.get("ny"))
    e.setdefault("matchTimeSeconds", e.get("matchClockSeconds")); e.setdefault("timestamp", 1790000000000 + i * 1000)
    e.setdefault("createdAt", e["timestamp"])
    ev.append(e)
def squad(sq, side):
    sq = dict(sq); sq.setdefault("teamSide", side)
    sq["players"] = [{**p, "name": p.get("name", "")} for p in sq["players"]]   # names stay absent (empty)
    return sq
m = {
    "id": "real-ballylanders-galbally", "createdAt": 1790000000000, "updatedAt": 1790000000000,
    "homeTeamName": d["homeTeamName"], "awayTeamName": d["awayTeamName"], "venue": "", "sport": d["sport"],
    "matchType": "friendly", "halfDurationMinutes": d["halfDurationMinutes"], "scorelineSnapshot": d["scorelineSnapshot"],
    "eventCount": len(ev), "events": ev, "homeSquad": squad(d["homeSquad"], "HOME"), "awaySquad": squad(d["awaySquad"], "AWAY"),
    "homeSquadLiveState": [], "awaySquadLiveState": [],
    "restoreContext": {"matchState": "FULL_TIME", "currentHalf": 2, "matchTimeSeconds": d["halfDurationMinutes"] * 60,
                       "firstHalfAttackingDirection": d.get("firstHalfAttackingDirection", "right"), "firstHalfEndSeconds": d["halfDurationMinutes"] * 60},
}
json.dump([m], open(out, "w"), indent=1)
print(len(ev), "events", m["homeTeamName"], "v", m["awayTeamName"])
