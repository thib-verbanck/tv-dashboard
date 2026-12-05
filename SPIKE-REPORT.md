# Phase 0 — Spike report (TV Market Dashboard)

Status: 5 Dec 2026. **S3 done. S1, S2 run on Netlify; S4 needs the TV.**

**Hosting change:** GitHub Actions is blocked (account billing lock), so hosting and data fetching move to Netlify (free plan), deployed automatically from this repo.

| Spike | Status | Result |
|---|---|---|
| S1 Quote data | Ready to run on Netlify (`/api/spike`) | — |
| S2 News feeds | Ready to run on Netlify (`/api/spike`) | — |
| S3 Market calendars | **PASS** | `pandas_market_calendars` 5.x, calendars `XAMS` and `NYSE` |
| S4 TV browser | Test page ready (`tv-test.html`) | Needs you in front of the TV |

## Why S1/S2 have not run yet

My cloud workspace's network policy blocks Yahoo, Stooq, Google News and De Tijd, and I could not get it changed. That doesn't affect the result: the spec asks for these spikes to run **from a GitHub Actions runner**, because that's where the real job runs. `.github/workflows/spike.yml` does exactly that.

## S3 — Market calendars: PASS

Checked offline with `pandas_market_calendars` (it ships its own holiday rules, so no network is needed at runtime).

- **Regular hours (Brussels time):** Euronext 09:00–17:30. NYSE 15:30–22:00.
- **DST gap weeks handled:** NYSE shows 14:30–21:00 Brussels on 9–27 Mar 2026 and 26–30 Oct 2026, back to 15:30 after. ✔
- **Holidays:** both closed Fri 25 Dec 2026 and Fri 1 Jan 2027. NYSE closed Good Friday, Memorial Day, 3 Jul (observed), Thanksgiving. Euronext closed Good Friday, Easter Monday, 1 May. ✔
- **Half days:** Euronext closes 14:05 on 24 and 31 Dec (matches Euronext's official early close). NYSE 13:00 ET (19:00 Brussels) on 27 Nov and 24 Dec. ✔
- XAMS stands in for "Euronext". Brussels (XBRU) has the same hours and holidays for cash equities.

**Decision:** use `pandas_market_calendars`. Store the next 14 days of sessions as epoch-ms pairs in `data.json`. The page derives "Open · closes 17:30" / "Closed · opens Mon 09:00" from these.

## S1 — Quote data: how to run, what to look at

`spikes/spike_data.py` fetches 2 years of daily closes per instrument with `yfinance` and computes day/week/month/YTD, using the definitions in §5. I verified this calculation against hand-computed values on synthetic data. It also tests Stooq CSV symbols as a fallback.

**Pass criteria:** all 8 tickers return ≥ 250 points with a last date within 1–3 days, and this holds across several scheduled runs (the workflow runs every 30 min).

**Things I expect:**
- Yahoo sometimes rate-limits datacenter IPs (`YFRateLimitError` / 429). If that happens only occasionally, the "keep previous value" resilience rule covers it.
- Stooq now often asks for an API key or a captcha on CSV downloads. Treat it as a "maybe" until the run shows otherwise.
- If Yahoo fails consistently, the next candidates are **Twelve Data free** (800 calls/day, covers indices, FX, BTC and most EU ETFs) and **Alpha Vantage free** (25 calls/day, too low for 8 tickers × 48 runs, but fine if history is cached and only the latest price is fetched).

## S2 — News feeds: how to run, what to look at

The same script checks the three Google News queries from §6. For De Tijd it:
- scans the homepage for `<link rel="alternate" type="application/rss+xml">`, and
- tries a list of likely `/rss/...` URLs.

Each feed reports the item count, how many items are under 24 h old, and the 3 newest titles (with the " - Source" suffix stripped).

**Pass criteria:** each feed returns HTTP 200 with at least 5 items under 24 h old. If a native De Tijd feed passes, it replaces the Google News query for De Tijd.

## S4 — TV browser check (your part)

Open `https://our-tv-dashboard.netlify.app/tv-test.html` in the Samsung **Internet** app on the TV. The page shows a large clock, minutes since load, 25 feature tests (ES2015–ES2020, fetch, SVG, CSS, Fullscreen), the user agent, and a log of key presses and visibility changes.

Please report:
1. **Features:** the "x/25 pass" line and any red FAIL rows. A photo of the screen is fine. Also the user-agent line.
2. **Autorun:** Settings > General > Smart Features > *Autorun Last App* = On. Leave the test page open, turn the TV off with the remote, wait 1 min, turn it on. Does the page come back by itself, and within how many seconds? If not, also try *Autorun Smart Hub* = On and repeat.
3. **Fullscreen:** press OK on the remote. Does "Fullscreen: ACTIVE" appear, and does the browser's address bar disappear?
4. **Long run:** first turn off Settings > General > System Manager > *Auto Protection Time*, and the eco timers (*Auto Power Off*, *No Signal Power Off*). Then leave the page open 2+ hours. Does the clock still tick, and what does "Running for" show? Any screensaver?
5. **Remote keys:** press Left, Right and OK. Which key codes show in the log? (Expected 37, 39, 13.)

**Decision gate:** if point 2 or point 3 fails, we use option B (packaged Tizen app). Otherwise option A (bookmark in the browser).

## Next step after the report

With the S1/S2 job summaries and your S4 answers, I'll build the real `index.html`, `config.json`, `fetch_data.py` and `update.yml`, and delete the spike workflow.
