# Home Dashboard (TV)

Full-screen home dashboard for the living-room TV. Live at **https://our-tv-dashboard.netlify.app/**

- **Header:** greeting, clock, weather with a 2-hour rain outlook ("Dry until 11:05, then light rain"), sunrise/sunset, market status, best solar window, next bin collection.
- **Views (40 s each):** Markets (YTD chart + Day/Week/Month per instrument) · Weather & sun (radar rain next 2 h, next 24 h, sun power, 5 days) · News.
- **Night mode** (23:00–06:30): dark screen with clock, tomorrow's weather, solar window and bins.
- **Theme** follows the time of day (cool morning, neutral day, warm evening).
- **Remote:** OK = fullscreen, then OK switches view (pointer on the left 30 % = back). Arrow/channel keys also work where the browser passes them on.

## How it works

| Part | File | Notes |
|---|---|---|
| Page | `index.html` | Plain HTML/CSS/JS, no libraries. ES2017. Belgian number format by hand. Brussels time computed by hand, so it's right whatever the TV's time-zone setting. |
| Data API | `netlify/functions/data.mjs` → `/api/data` | Yahoo chart API (quotes) + RSS. Refreshes at most every 15 min, keeps the last good value per source (Netlify Blobs) and flags failures. |
| Rain nowcast | `netlify/functions/rain.mjs` → `/api/rain` | Buienradar radar, 5-minute steps for 2 h. Falls back to Open-Meteo 15-minute forecast. |
| Bins | `netlify/functions/waste.mjs` → `/api/waste` | Recycle! app (Fost Plus). Address from Netlify environment variables, cached 6 h. |
| Weather + sun power | in `index.html` | Open-Meteo, straight from the browser. Sun power = irradiance on your panel plane × kWp × performance ratio. |
| Settings | `config.json` | Instruments, news feeds, location, rotation, night hours, solar panels. Edit on GitHub; Netlify redeploys automatically. |
| Market hours | `data/sessions.json` | Euronext + NYSE sessions through **end of 2027**, holiday- and half-day-aware. Regenerate yearly with `tools/gen_sessions.py`. |
| Hosting | Netlify (free plan) | Auto-deploys every push to `main`. GitHub Actions/Pages are not used. |

Other endpoints: `/api/data?refresh` forces a refresh · `/api/spike` (Phase 0 data check) · `/tv-test.html` (TV browser check) · `/?sample` shows sample data.

## Editing the config

- **Instruments:** each has `id`, `label`, `sub`, `ticker` (Yahoo symbol) and `decimals`.
- **Rotation:** `rotation.seconds` sets the time per view; `rotation.views` sets the order; `rotation.newsPages` is how many different sets of headlines the news screen cycles through, one set per round (`news.perGroup` headlines per column are fetched).
- **News:** `news.groups[].feeds` lists the feeds for each group. `fallback` feeds are used when the main feeds give too few headlines.

## Solar panels

Set `solar` in `config.json`:
- `kwp`: total panel power in kWp.
- `tilt`: panel angle in degrees (0 = flat).
- `azimuth`: panel direction. 0 = south, −90 = east, 90 = west, ±180 = north.
- `performance`: overall system efficiency, about 0,85.

The "best window" is the block of hours around the peak with at least 60 % of peak output.

## Bin collection (address stays private)

In Netlify: **Site configuration › Environment variables › Add a variable**. Add these three:

| Key | Example |
|---|---|
| `RECYCLE_ZIP` | `9850` |
| `RECYCLE_STREET` | street name as written on recycleapp.be |
| `RECYCLE_HOUSE` | house number |

Then **Deploys › Trigger deploy**. Check the result at `/api/waste`.

## Regenerating market hours (once a year)

```
pip install pandas_market_calendars
python tools/gen_sessions.py 2027-12-01 2028-12-31
```

Commit `data/sessions.json`.

## TV setup

See [SPIKE-REPORT.md](SPIKE-REPORT.md) §S4. Starting the dashboard automatically at every power-on is still open.
