# TV Market Dashboard

Full-screen market dashboard for the living-room TV. Live at **https://our-tv-dashboard.netlify.app/**

- **Views (40 s each):** Charts (YTD chart + Day/Week/Month/YTD per instrument) · News (International / Belgium). The Markets table view still exists; add `"markets"` to `rotation.views` in `config.json` to bring it back.
- **Header:** clock, weather for Merendree (Open-Meteo), and Euronext / Wall St / Crypto status.
- **Remote:** ◀ ▶ switch views, OK = fullscreen.

## How it works

| Part | File | Notes |
|---|---|---|
| Page | `index.html` | Plain HTML/CSS/JS, no libraries. ES2017. Belgian number format by hand. Brussels time computed by hand, so it's right whatever the TV's time-zone setting. |
| Data API | `netlify/functions/data.mjs` → `/api/data` | Yahoo chart API (quotes) + RSS. Refreshes at most every 15 min, keeps the last good value per source (Netlify Blobs) and flags failures. |
| Settings | `config.json` | Instruments, news feeds, location, rotation. Edit on GitHub; Netlify redeploys automatically. |
| Market hours | `data/sessions.json` | Euronext + NYSE sessions through **end of 2027**, holiday- and half-day-aware. Regenerate yearly with `tools/gen_sessions.py`. |
| Hosting | Netlify (free plan) | Auto-deploys every push to `main`. GitHub Actions/Pages are not used. |

Other endpoints: `/api/data?refresh` forces a refresh · `/api/spike` (Phase 0 data check) · `/tv-test.html` (TV browser check) · `/?sample` shows sample data.

## Editing the config

- **Instruments:** each has `id`, `label`, `sub`, `ticker` (Yahoo symbol) and `decimals`.
- **Rotation:** `rotation.seconds` sets the time per view; `rotation.views` sets the order.
- **News:** `news.groups[].feeds` lists the feeds for each group. `fallback` feeds are used when the main feeds give too few headlines.

## Regenerating market hours (once a year)

```
pip install pandas_market_calendars
python tools/gen_sessions.py 2027-12-01 2028-12-31
```

Commit `data/sessions.json`.

## TV setup

See [SPIKE-REPORT.md](SPIKE-REPORT.md) §S4. Starting the dashboard automatically at every power-on is still open.
