// /api/waste — upcoming waste collections from the Recycle! app (Fost Plus).
// The address is read from Netlify environment variables, never from the public repo:
//   RECYCLE_ZIP     e.g. 9850
//   RECYCLE_STREET  street name, as on recycleapp.be
//   RECYCLE_HOUSE   house number
// Cached for 6 hours; on failure the last good result is served with `error`.
import cfg from "../../config.json" with { type: "json" };

const API = "https://api.fostplus.be/recycle-public/app/v1";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const CACHE_H = 6;

let memory = null;
async function store() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const s = getStore("dashboard");
    return { get: () => s.get("waste", { type: "json" }), set: (v) => s.setJSON("waste", v) };
  } catch (e) {
    return { get: async () => memory, set: async (v) => { memory = v; } };
  }
}

async function getText(url, headers) {
  const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.replace(API, "")}`);
  return r.text();
}

// The public web app embeds its API secret in its main JS bundle.
async function findSecret() {
  const home = await getText("https://www.recycleapp.be/");
  const scripts = [...home.matchAll(/src="([^"]*\.js)"/g)].map((m) => new URL(m[1], "https://www.recycleapp.be/").href);
  for (const src of scripts.reverse()) {
    const js = await getText(src).catch(() => "");
    const m = js.match(/secret\s*:\s*"([^"]{20,})"/);
    if (m) return m[1];
  }
  throw new Error("secret not found on recycleapp.be");
}

const iso = (d) => d.toISOString().slice(0, 10);

export async function fetchCollections({ zip, street, house, lang }) {
  const secret = await findSecret();
  const tok = JSON.parse(await getText(`${API}/access-token`, { "x-consumer": "recycleapp.be", "x-secret": secret }));
  const h = { "x-consumer": "recycleapp.be", Authorization: tok.accessToken };
  const zips = JSON.parse(await getText(`${API}/zipcodes?q=${encodeURIComponent(zip)}`, h)).items || [];
  if (!zips.length) throw new Error(`zip ${zip} not found`);
  const zipId = zips[0].id;
  const streets = JSON.parse(await getText(`${API}/streets?q=${encodeURIComponent(street)}&zipcodes=${encodeURIComponent(zipId)}`, h)).items || [];
  if (!streets.length) throw new Error(`street not found for ${zip}`);
  const streetId = streets[0].id;
  const from = new Date(), until = new Date(Date.now() + 42 * 864e5);
  const col = JSON.parse(await getText(`${API}/collections?zipcodeId=${encodeURIComponent(zipId)}&streetId=${encodeURIComponent(streetId)}` +
    `&houseNumber=${encodeURIComponent(house || "1")}&fromDate=${iso(from)}&untilDate=${iso(until)}&size=100`, h));
  const byDate = new Map();
  for (const it of col.items || []) {
    if (it.type && it.type !== "collection") continue;
    const f = it.fraction || {};
    const names = f.name || {};
    const date = String(it.timestamp || "").slice(0, 10);
    if (!date) continue;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push({ name: names[lang] || names.nl || names.en || "?", color: f.color || "#888888" });
  }
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, items]) => ({ date, items }));
}

export default async () => {
  const zip = process.env.RECYCLE_ZIP, street = process.env.RECYCLE_STREET, house = process.env.RECYCLE_HOUSE;
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" };
  if (!zip || !street) {
    return new Response(JSON.stringify({ configured: false, collections: [] }), { headers });
  }
  const s = await store();
  let prev = null;
  try { prev = await s.get(); } catch (e) { prev = null; }
  if (prev && prev.collections && Date.now() - prev.generated < CACHE_H * 36e5 && prev.key === zip + street + house) {
    return new Response(JSON.stringify(prev), { headers });
  }
  let out;
  try {
    const collections = await fetchCollections({ zip, street, house, lang: (cfg.waste && cfg.waste.language) || "nl" });
    out = { configured: true, generated: Date.now(), key: zip + street + house, collections };
    try { await s.set(out); } catch (e) { /* ignore */ }
  } catch (e) {
    out = prev ? { ...prev, error: String(e.message || e) } : { configured: true, error: String(e.message || e), collections: [] };
  }
  delete out.key;
  return new Response(JSON.stringify(out), { headers });
};

export const config = { path: "/api/waste" };
