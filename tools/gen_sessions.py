"""Generate data/sessions.json: market sessions (epoch ms open/close pairs)
for Euronext (XAMS) and NYSE, holiday- and half-day-aware.

Run once a year (or when the file is about to run out):
    pip install pandas_market_calendars
    python tools/gen_sessions.py 2026-12-01 2027-12-31
"""
import json
import sys

import pandas_market_calendars as mcal

start, end = (sys.argv[1:3] + [None, None])[:2]
start = start or "2026-12-01"
end = end or "2027-12-31"
out = {"generated": start + ".." + end, "markets": {}}
for key, code in (("euronext", "XAMS"), ("nyse", "NYSE")):
    s = mcal.get_calendar(code).schedule(start_date=start, end_date=end)
    out["markets"][key] = [
        [int(o.timestamp() * 1000), int(c.timestamp() * 1000)]
        for o, c in zip(s.market_open, s.market_close)
    ]
with open("data/sessions.json", "w") as fh:
    json.dump(out, fh, separators=(",", ":"))
print({k: len(v) for k, v in out["markets"].items()})
