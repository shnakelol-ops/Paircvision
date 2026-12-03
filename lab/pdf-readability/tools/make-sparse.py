"""make-sparse.py — derive a sparse saved-match store from a full one (EXPERIMENT).

    python3 make-sparse.py <saved-matches.json> <out.json> [step=7]

Keeps every <step>-th logged event (in logged order) of the first saved match, so
the result is a lightly logged version of the same match: same teams, squads,
venue and sport, events spread over both halves. Only `events` and `eventCount`
change; `scorelineSnapshot` (a list-screen label the PDF does not read) is
rewritten to say it is a derived fixture.
"""
import json, sys
src, out = sys.argv[1], sys.argv[2]
step = int(sys.argv[3]) if len(sys.argv) > 3 else 7
store = json.load(open(src))
m = dict(store[0])
m["events"] = [e for i, e in enumerate(m["events"]) if i % step == 0]
m["eventCount"] = len(m["events"])
m["scorelineSnapshot"] = f"Sparse fixture derived from {store[0]['homeTeamName']} v {store[0]['awayTeamName']} (every {step}th event)"
json.dump([m], open(out, "w"), indent=1)
print(f"{len(store[0]['events'])} -> {len(m['events'])} events")
