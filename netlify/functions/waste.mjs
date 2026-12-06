// /api/waste — upcoming waste collections from the Recycle! app (Fost Plus).
// The address is read from Netlify environment variables, never from the public repo:
//   RECYCLE_ZIP     e.g. 9850
//   RECYCLE_STREET  street name, as on recycleapp.be
//   RECYCLE_HOUSE   house number
// Cached for 6 hours; on failure the last good result is served with `error`.
import cfg from "../../config.json" with { type: "json" };

// Since Aug 2026 Fost Plus serves a public endpoint that only needs the x-consumer header
// (the old /app/v1 secret + access-token flow was retired).
const API = "https://api.fostplus.be/recyclecms/public/v1";
// Same headers as the working Home Assistant integration (mampfes/hacs_waste_collection_schedule).
const HEADERS = { "x-consumer": "recycleapp.be", "User-Agent": "" };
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

async function getJson(path, params, method = "GET") {
  const url = `${API}/${path}?` + new URLSearchParams(params).toString();
  const r = await fetch(url, { method, headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!r.ok) {
    let detail = "";
    try {
      const t = await r.text();
      try { const j = JSON.parse(t); detail = [j.name, j.message, j.details && JSON.stringify(j.details)].filter(Boolean).join(" · "); }
      catch (e) { detail = t; }
      detail = detail.replace(/\s+/g, " ").slice(0, 600);
    } catch (e) { detail = ""; }
    throw new Error(`HTTP ${r.status} for ${path}` + (detail ? `: ${detail}` : ""));
  }
  return r.json();
}

const iso = (d) => d.toISOString().slice(0, 10);
const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

export async function fetchCollections({ zip, street, house, lang }) {
  // Accept "9850", " 9850 " or "9850 Merendree": the API wants just the 4-digit postcode.
  zip = (String(zip).match(/\d{4}/) || [String(zip).trim()])[0];
  street = String(street).trim();
  house = String(house || "1").trim();
  const zips = ((await getJson("zipcodes", { q: zip })).items || []).filter((z) => z.available !== false);
  if (!zips.length) throw new Error(`zip ${zip} not found`);
  let streetItem = null, zipItem = null;
  for (const z of zips) {
    const items = (await getJson("streets", { q: street, zipcodes: z.id }, "POST")).items || [];
    const exact = items.find((it) => norm(it.name) === norm(street) ||
      Object.values(it.names || {}).some((n) => norm(n) === norm(street)));
    if (exact || (items.length && !streetItem)) { streetItem = exact || items[0]; zipItem = z; }
    if (exact) break;
  }
  if (!streetItem) throw new Error(`street not found for ${zip}`);
  const from = new Date(), until = new Date(Date.now() + 42 * 864e5);
  const col = await getJson("collections", {
    zipcodeId: zipItem.id, streetId: streetItem.id, houseNumber: house || "1",
    fromDate: iso(from), untilDate: iso(until),
  });
  const byDate = new Map();
  for (const it of col.items || []) {
    if (it.type && it.type !== "collection") continue;
    if (it.exception && it.exception.replacedBy) continue;
    const f = it.fraction || {}, names = f.name || {};
    const date = String(it.timestamp || "").slice(0, 10);
    if (!date) continue;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push({ name: names[lang] || names.nl || names.en || names.fr || "?", color: f.color || "#888888" });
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
