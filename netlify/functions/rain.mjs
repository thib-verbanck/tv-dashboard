// /api/rain — radar-based rain nowcast (Buienradar, 5-minute steps, next ~2 hours).
// The page falls back to Open-Meteo's 15-minute forecast if this fails.
import cfg from "../../config.json" with { type: "json" };

const UA = { "User-Agent": "Mozilla/5.0 (home TV dashboard)" };

// Buienradar value 0-255 -> mm/h
export const toMmh = (v) => (v <= 0 ? 0 : Math.round(Math.pow(10, (v - 109) / 32) * 100) / 100);

export function parseRaintext(text) {
  const steps = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d{1,3})\|(\d{2}:\d{2})/);
    if (m) steps.push({ t: m[2], mm: toMmh(Number(m[1])) });
  }
  return steps;
}

export default async () => {
  const { lat, lon } = cfg.location;
  let body;
  try {
    const r = await fetch(`https://gpsgadget.buienradar.nl/data/raintext?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`,
      { headers: UA, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const steps = parseRaintext(await r.text());
    if (steps.length < 6) throw new Error("no steps");
    body = { source: "Buienradar", generated: Date.now(), steps };
  } catch (e) {
    body = { error: String((e && e.message) || e), generated: Date.now(), steps: [] };
  }
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=120", "access-control-allow-origin": "*" },
  });
};

export const config = { path: "/api/rain" };
