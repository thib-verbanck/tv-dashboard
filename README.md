# TV Market Dashboard

Phase 0 (validation spikes). See [SPIKE-REPORT.md](SPIKE-REPORT.md).

- `spikes/spike_data.py` — S1 quotes, S2 news, S3 calendars. Runs in GitHub Actions via `.github/workflows/spike.yml`.
- `tv-test.html` — S4 page to open on the Samsung TV.

## Run the spikes
1. Push this repo to GitHub as a **public** repo named `tv-dashboard`.
2. Settings > Pages > Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Actions tab > enable workflows > "Phase 0 spike" > *Run workflow*. Results appear in the run's Summary.
4. It also runs every 30 min. After a few hours, check that the runs are consistently green.
