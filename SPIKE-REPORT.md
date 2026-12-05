# Phase 0 — Spike report (TV Market Dashboard)

Status: 5 Dec 2026. **S1, S2, S3 PASS. S4: features and fullscreen PASS; autorun and long run pending.**

**Hosting change:** GitHub Actions is blocked (account billing lock), so hosting and data fetching move to Netlify (free plan), deployed automatically from this repo.

| Spike | Status | Result |
|---|---|---|
| S1 Quote data | **PASS** | Yahoo chart API from Netlify, all 8 instruments. Stooq blocked (403). |
| S2 News feeds | **PASS** | Google News OK for all three. De Tijd has native RSS: use it. |
| S3 Market calendars | **PASS** | `pandas_market_calendars` 5.x, calendars `XAMS` and `NYSE` |
| S4 TV browser | Partial | 25/25 feature tests pass (up to ES2020). Fullscreen works. Autorun after TV off/on and 2 h run not yet tested. |

## S3 — Market calendars: PASS

Checked offline with `pandas_market_calendars` (it ships its own holiday rules, so no network is needed at runtime).

- **Regular hours (Brussels time):** Euronext 09:00–17:30. NYSE 15:30–22:00.
- **DST gap weeks handled:** NYSE shows 14:30–21:00 Brussels on 9–27 Mar 2026 and 26–30 Oct 2026, back to 15:30 after. ✔
- **Holidays:** both closed Fri 25 Dec 2026 and Fri 1 Jan 2027. NYSE closed Good Friday, Memorial Day, 3 Jul (observed), Thanksgiving. Euronext closed Good Friday, Easter Monday, 1 May. ✔
- **Half days:** Euronext closes 14:05 on 24 and 31 Dec (matches Euronext's official early close). NYSE 13:00 ET (19:00 Brussels) on 27 Nov and 24 Dec. ✔
- XAMS stands in for "Euronext". Brussels (XBRU) has the same hours and holidays for cash equities.

**Decision:** use `pandas_market_calendars`. Store the next 14 days of sessions as epoch-ms pairs in `data.json`. The page derives "Open · closes 17:30" / "Closed · opens Mon 09:00" from these.

## S1 — Quote data: PASS (Yahoo), Stooq ruled out

Run from Netlify Functions (us-east-2), 5 Dec 2026 13:51 UTC. Endpoint: Yahoo chart API `v8/finance/chart/<ticker>?range=2y&interval=1d`, the same API yfinance uses. No key needed.

| Instrument | Points (2y) | Last date | Last | Day | Week | Month | YTD | Latency |
|---|---|---|---|---|---|---|---|---|
| IWDA.AS | 510 | 2026-12-04 | 129,65 EUR | −0,98 % | +1,90 % | −0,67 % | +16,25 % | 279 ms |
| EMIM.AS | 509 | 2026-12-04 | 44,87 EUR | −2,27 % | +3,16 % | −0,47 % | +16,91 % | 516 ms |
| ^GSPC | 501 | 2026-12-04 | 7.297,07 | −1,47 % | −0,01 % | −5,09 % | +6,60 % | 314 ms |
| ^NDX | 501 | 2026-12-04 | 26.895,39 | −2,59 % | +0,63 % | −5,42 % | +6,52 % | 473 ms |
| GC=F | 502 | 2026-12-04 | 3.783,30 USD | +0,33 % | +3,95 % | −7,11 % | −12,85 % | 293 ms |
| BZ=F | 502 | 2026-12-04 | 91,63 USD | −1,41 % | −3,99 % | −3,16 % | +50,58 % | 417 ms |
| EURUSD=X | 518 | 2026-12-04 | 1,0813 (live 1,0830) | −0,29 % | −1,45 % | −3,52 % | −7,95 % | 464 ms |
| BTC-EUR | 731 | 2026-12-05 | 38.902,81 EUR | −7,11 % | −28,21 % | −42,48 % | −47,84 % | 503 ms |

- All 8 instruments return about 2 years of daily closes, enough for YTD in January and a 1-year history.
- **Stooq: FAIL.** HTTP 403 for every symbol from Netlify, so it's no longer a usable fallback.
- **Build notes:**
  - Use `meta.regularMarketPrice` as the "last" price. The last daily bar can lag, as EUR/USD shows.
  - Cache the function response for 15 min, so Yahoo is called about 4 times an hour.
  - Store the last good value per instrument (Netlify Blobs) and show it with an error flag if Yahoo fails.
- **Contingency** if Yahoo starts blocking Netlify: Twelve Data free tier (needs a free API key).
- **Still open:** stability over days. The cached design keeps traffic to Yahoo very low. Spot-checking 3 figures against a public source is part of acceptance testing.

## S2 — News feeds: PASS

| Feed | HTTP | Items | < 24 h | Newest |
|---|---|---|---|---|
| Reuters (Google News) | 200 | 100 | 100 | 94 min |
| Bloomberg (Google News) | 200 | 100 | 98 | 82 min |
| De Tijd (Google News) | 200 | 100 | 98 | 48 min |
| De Tijd `/rss/nieuws.xml` | 200 | 10 | 10 | 197 min |
| De Tijd `/rss/ondernemen.xml` | 200 | 10 | 10 | 296 min |
| De Tijd `/rss/markten_live.xml` | 200 | 10 | 8 | 1011 min (Saturday) |
| De Tijd `/rss/top_stories.xml`, `/rss/beleggen.xml` | 404 | – | – | – |

- The homepage doesn't advertise feeds, but `/rss/<section>.xml` works for several sections.
- **Decision:**
  - De Tijd column: native RSS, merging `nieuws.xml` and `markten_live.xml`, de-duplicated by title, newest first. Fall back to the Google News query if both fail.
  - Reuters and Bloomberg: the Google News queries as specified.
- **Build note:** some Google News titles still end in " - De Tijd" after one strip. Strip the suffix using the item's `<source>` name, repeating until none is left.

## S4 — Results so far (5 Dec 2026)

1. **Features: PASS.** 25/25, including ES2018–ES2020 syntax, fetch, inline SVG, CSS grid and flex gap. The ES2017 target in §8 is a comfortable margin.
2. **Autorun: not yet tested.** This decides option A or B.
3. **Fullscreen: PASS.** It works well from a visible on-screen button. The dashboard will show a small "Press OK for fullscreen" hint until fullscreen is active.
4. **Long run: pending.**
5. **Key codes: pending.** Not blocking: the dashboard will accept both `key` names and codes 37/39/13.

## S4 — TV browser check (your part)

Open `https://our-tv-dashboard.netlify.app/tv-test.html` in the Samsung **Internet** app on the TV. The page shows a large clock, minutes since load, 25 feature tests (ES2015–ES2020, fetch, SVG, CSS, Fullscreen), the user agent, and a log of key presses and visibility changes.

Please report:
1. **Features:** the "x/25 pass" line and any red FAIL rows. A photo of the screen is fine. Also the user-agent line.
2. **Autorun:** Settings > General > Smart Features > *Autorun Last App* = On. Leave the test page open, turn the TV off with the remote, wait 1 min, turn it on. Does the page come back by itself, and within how many seconds? If not, also try *Autorun Smart Hub* = On and repeat.
3. **Fullscreen:** press OK on the remote. Does "Fullscreen: ACTIVE" appear, and does the browser's address bar disappear?
4. **Long run:** first turn off Settings > General > System Manager > *Auto Protection Time*, and the eco timers (*Auto Power Off*, *No Signal Power Off*). Then leave the page open 2+ hours. Does the clock still tick, and what does "Running for" show? Any screensaver?
5. **Remote keys:** press Left, Right and OK. Which key codes show in the log? (Expected 37, 39, 13.)

**Decision gate:** if point 2 or point 3 fails, we use option B (packaged Tizen app). Otherwise option A (bookmark in the browser).

## Architecture (revised)

GitHub Actions is unavailable (account billing lock), so the pipeline moves to Netlify (free plan, auto-deploys from this repo):

| Spec item | Replaced by |
|---|---|
| GitHub Pages | Netlify static hosting |
| `update.yml` + `fetch_data.py` every 20–30 min | Netlify Function `/api/data`. It fetches Yahoo and the feeds, is cached for 15 min and keeps the last good values in Netlify Blobs. |
| `pandas_market_calendars` at runtime | `sessions.json`, generated with `spikes/spike_data.py` logic and committed. Regenerate yearly. |

