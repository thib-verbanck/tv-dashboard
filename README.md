# TV Market Dashboard

Hosted on Netlify: https://our-tv-dashboard.netlify.app/ (auto-deploys from `main`).

Phase 0 (validation spikes). See [SPIKE-REPORT.md](SPIKE-REPORT.md).

- `netlify/functions/spike.mjs` — S1 quotes + S2 news, runs on Netlify. Open https://our-tv-dashboard.netlify.app/api/spike
- `tv-test.html` — S4 page for the Samsung TV: https://our-tv-dashboard.netlify.app/tv-test.html
- `spikes/spike_data.py` — original Python version (S1–S3), kept for reference and for regenerating market calendars.

GitHub Actions/Pages are not used: the GitHub account's Actions are locked by a billing issue, and Netlify builds independently of Actions.
