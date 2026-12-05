"""Phase 0 spikes S1 (quotes), S2 (news), S3 (calendars).

Run on a GitHub Actions runner. Writes a Markdown report to stdout
(the workflow appends it to the job summary) and spike_result.json.
"""
import datetime as dt
import io
import json
import re
import sys
import time
import traceback

import feedparser
import pandas as pd
import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"}

INSTRUMENTS = [
    # label, yahoo ticker, stooq candidates
    ("MSCI World", "IWDA.AS", ["iwda.nl", "iwda.uk"]),
    ("Emerging Markets", "EMIM.AS", ["emim.nl", "emim.uk"]),
    ("S&P 500", "^GSPC", ["^spx"]),
    ("Nasdaq 100", "^NDX", ["^ndx"]),
    ("Gold", "GC=F", ["gc.f", "xauusd"]),
    ("Brent", "BZ=F", ["cb.f"]),
    ("EUR/USD", "EURUSD=X", ["eurusd"]),
    ("Bitcoin", "BTC-EUR", ["btceur", "btc.v"]),
]

NEWS = {
    "Reuters": "https://news.google.com/rss/search?q=site:reuters.com+business+when:1d&hl=en-US&gl=US&ceid=US:en",
    "Bloomberg": "https://news.google.com/rss/search?q=site:bloomberg.com+markets+when:1d&hl=en-US&gl=US&ceid=US:en",
    "De Tijd (Google News)": "https://news.google.com/rss/search?q=site:tijd.be+when:1d&hl=nl&gl=BE&ceid=BE:nl",
}
TIJD_CANDIDATES = [
    "https://www.tijd.be/rss/top_stories.xml",
    "https://www.tijd.be/rss/nieuws.xml",
    "https://www.tijd.be/rss/markten_live.xml",
    "https://www.tijd.be/rss/ondernemen.xml",
    "https://www.tijd.be/rss/beleggen.xml",
    "https://www.tijd.be/rss",
    "https://www.tijd.be/feed",
]

out = []
result = {"run_utc": dt.datetime.now(dt.timezone.utc).isoformat()}


def p(line=""):
    out.append(line)


def changes(s):
    """s: pd.Series of closes indexed by naive date, ascending."""
    s = s.dropna()
    last_d, last = s.index[-1], float(s.iloc[-1])

    def ref_on_or_before(d):
        sub = s[s.index <= d]
        return float(sub.iloc[-1]) if len(sub) else None

    def pct(ref):
        return None if not ref else round((last / ref - 1) * 100, 2)

    prev = float(s.iloc[-2]) if len(s) > 1 else None
    w = ref_on_or_before(last_d - pd.Timedelta(days=7))
    m = ref_on_or_before(last_d - pd.DateOffset(months=1))
    y = ref_on_or_before(pd.Timestamp(last_d.year - 1, 12, 31))
    return {"last": last, "date": str(last_d.date()), "n": len(s),
            "d": pct(prev), "w": pct(w), "m": pct(m), "ytd": pct(y)}


# ---------------- S1 Yahoo ----------------
p("## S1 — Quotes")
p("### Yahoo (yfinance)")
try:
    import yfinance as yf
    p(f"yfinance {yf.__version__}")
except Exception as e:
    yf = None
    p(f"yfinance import FAILED: {e}")
p("")
p("| Label | Ticker | Status | Points | Last date | Last | Day % | Week % | Month % | YTD % | Time |")
p("|---|---|---|---|---|---|---|---|---|---|---|")
result["yahoo"] = {}
for label, tk, _ in INSTRUMENTS:
    t0 = time.time()
    try:
        h = yf.Ticker(tk).history(period="2y", interval="1d", auto_adjust=False)
        if h.empty:
            raise RuntimeError("empty")
        s = h["Close"]
        s.index = s.index.tz_localize(None).normalize()
        c = changes(s)
        result["yahoo"][tk] = c
        p(f"| {label} | `{tk}` | PASS | {c['n']} | {c['date']} | {c['last']:.4f} | {c['d']} | {c['w']} | {c['m']} | {c['ytd']} | {time.time()-t0:.1f}s |")
    except Exception as e:
        result["yahoo"][tk] = {"error": repr(e)}
        p(f"| {label} | `{tk}` | **FAIL** `{repr(e)[:80]}` | | | | | | | | {time.time()-t0:.1f}s |")

# ---------------- S1 Stooq ----------------
p("")
p("### Stooq CSV (fallback candidate)")
p("| Label | Symbol | Status | Points | Last date | Last |")
p("|---|---|---|---|---|---|")
result["stooq"] = {}
for label, _, cands in INSTRUMENTS:
    for sym in cands:
        url = f"https://stooq.com/q/d/l/?s={sym}&i=d"
        try:
            r = requests.get(url, headers=UA, timeout=20)
            txt = r.text
            if r.status_code != 200 or not txt.startswith("Date"):
                raise RuntimeError(f"HTTP {r.status_code}: {txt[:60].strip()!r}")
            df = pd.read_csv(io.StringIO(txt), parse_dates=["Date"]).set_index("Date")
            result["stooq"][sym] = {"n": len(df), "last": str(df.index[-1].date())}
            p(f"| {label} | `{sym}` | PASS | {len(df)} | {df.index[-1].date()} | {df['Close'].iloc[-1]} |")
        except Exception as e:
            result["stooq"][sym] = {"error": repr(e)}
            p(f"| {label} | `{sym}` | FAIL `{repr(e)[:70]}` | | | |")

# ---------------- S2 News ----------------
p("")
p("## S2 — News")


def check_feed(name, url):
    try:
        r = requests.get(url, headers=UA, timeout=20)
        f = feedparser.parse(r.content)
        now = dt.datetime.now(dt.timezone.utc)
        items = []
        for e in f.entries:
            tp = e.get("published_parsed") or e.get("updated_parsed")
            ts = dt.datetime(*tp[:6], tzinfo=dt.timezone.utc) if tp else None
            title = re.sub(r"\s+-\s+[^-]+$", "", e.get("title", "")) if "news.google" in url else e.get("title", "")
            items.append((ts, title))
        fresh = [i for i in items if i[0] and now - i[0] < dt.timedelta(hours=24)]
        newest = max((i[0] for i in items if i[0]), default=None)
        age = f"{(now-newest).total_seconds()/60:.0f} min" if newest else "n/a"
        ok = r.status_code == 200 and len(fresh) > 0
        result.setdefault("news", {})[name] = {"url": url, "http": r.status_code, "items": len(items), "fresh24h": len(fresh), "ok": ok}
        p(f"| {name} | HTTP {r.status_code} | {len(items)} | {len(fresh)} | {age} | {'PASS' if ok else '**FAIL**'} |")
        for ts, t in sorted([i for i in items if i[0]], reverse=True)[:3]:
            p(f"|  ↳ | | | | {ts:%H:%M}Z | {t[:90].replace('|','/')} |")
        return ok
    except Exception as e:
        p(f"| {name} | error `{repr(e)[:60]}` | | | | **FAIL** |")
        return False


p("| Feed | HTTP | Items | <24h | Newest age | Result |")
p("|---|---|---|---|---|---|")
for n, u in NEWS.items():
    check_feed(n, u)

p("")
p("### De Tijd native RSS")
p("| Feed | HTTP | Items | <24h | Newest age | Result |")
p("|---|---|---|---|---|---|")
# discover advertised feeds on the homepage
cands = list(TIJD_CANDIDATES)
try:
    home = requests.get("https://www.tijd.be/", headers=UA, timeout=20).text
    for m in re.finditer(r'<link[^>]+type="application/(?:rss|atom)\+xml"[^>]*>', home):
        hm = re.search(r'href="([^"]+)"', m.group(0))
        if hm:
            href = hm.group(1)
            if href.startswith("/"):
                href = "https://www.tijd.be" + href
            if href not in cands:
                cands.insert(0, href)
    p(f"Homepage fetched, advertised feeds: {len(cands) - len(TIJD_CANDIDATES)}")
    p("")
except Exception as e:
    p(f"Homepage fetch failed: {e!r}")
    p("")
for u in cands:
    check_feed(u.replace("https://www.tijd.be", ""), u)

# ---------------- S3 calendars ----------------
p("")
p("## S3 — Market calendars")
try:
    import pandas_market_calendars as mcal
    for code in ("XAMS", "NYSE"):
        sch = mcal.get_calendar(code).schedule(
            start_date=dt.date.today(), end_date=dt.date.today() + dt.timedelta(days=14))
        p(f"- {code}: {len(sch)} sessions in next 14 days, first "
          f"{sch.market_open.iloc[0].tz_convert('Europe/Brussels'):%a %d %b %H:%M}–"
          f"{sch.market_close.iloc[0].tz_convert('Europe/Brussels'):%H:%M} Brussels")
except Exception:
    p("```\n" + traceback.format_exc() + "\n```")

print("\n".join(out))
with open("spike_result.json", "w") as fh:
    json.dump(result, fh, indent=1, default=str)
