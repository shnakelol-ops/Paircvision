"""realistic-names.py — give a saved-match store fictional, realistic player and team names (EXPERIMENT).

    python3 realistic-names.py <in.saved.json> <out.saved.json> <homeTeam> <awayTeam>

Only display strings change: team names, squad player names and the playerName
copied onto events. Ids, numbers, event kinds, sides and clocks are untouched,
so every statistic is the same. Names are invented combinations, not real players.
"""
import json, sys, re
src, out, home, away = sys.argv[1:5]
FIRST = ["Cian", "Darragh", "Eoin", "Fionn", "Oisín", "Ronan", "Seán", "Tadhg", "Conor", "Niall",
         "Ciarán", "Pádraig", "Diarmuid", "Shane", "Colm", "Kevin", "Brian", "Aidan", "Liam", "Mark",
         "Cathal", "Donal", "Jack", "Rory", "Eamon", "Cormac", "Killian", "Odhrán", "Senan", "Fiachra",
         "Ruairí", "Paul", "Declan", "Gearóid", "Emmet", "Barry", "Tomás", "Dylan", "Evan", "Michael"]
LAST = ["Ó Briain", "Kavanagh", "Moloney", "Fitzgerald", "Keane", "Ryan", "O'Connell", "Brennan", "Hogan", "Daly",
        "McCarthy", "Lynch", "Doherty", "Gleeson", "Nolan", "Walsh", "Corcoran", "Fennelly", "Mac Giolla Phádraig", "Quinlan",
        "Hennessy", "Murphy", "Cronin", "Hanrahan", "Tobin", "O'Sullivan", "Barrett", "Foley", "Ó Néill", "Costigan",
        "Delaney", "Kirwan", "Mulcahy", "Breen", "Gaffney", "Nagle", "Lenihan", "Twomey", "Coffey", "Phelan"]
store = json.load(open(src))
m = store[0]
names = {}
def nm(side, number):
    i = (number - 1) % 20 + (0 if side == "home" else 20)
    return f"{FIRST[i]} {LAST[(i * 7) % 40]}"
for side, key, live in [("home", "homeSquad", "homeSquadLiveState"), ("away", "awaySquad", "awaySquadLiveState")]:
    for p in m[key]["players"]:
        new = nm(side, p["number"]); names[p["name"]] = new; p["name"] = new
    for p in m.get(live) or []:
        if p.get("name") in names: p["name"] = names[p["name"]]
for e in m["events"]:
    if e.get("playerName") in names: e["playerName"] = names[e["playerName"]]
old_home, old_away = m["homeTeamName"], m["awayTeamName"]
m["homeTeamName"], m["awayTeamName"] = home, away
m["scorelineSnapshot"] = (m.get("scorelineSnapshot") or "").replace(old_home, home).replace(old_away, away)
txt = json.dumps(store, ensure_ascii=False, indent=1)
leftover = re.findall(r"[AB] (?:Home|Away) \d+", txt)
assert not leftover, f"unrenamed: {set(leftover)}"
open(out, "w").write(txt)
print(f"renamed {len(names)} players; {old_home} -> {home}, {old_away} -> {away}")
