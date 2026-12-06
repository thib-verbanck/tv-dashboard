// /api/data — market data, news and market sessions for the TV dashboard.
// Fetches Yahoo (quotes) and RSS feeds, at most once per CACHE_MIN minutes.
// Every source is fetched independently; on failure the previous value from
// the last good snapshot is kept and flagged with `error`.
import cfg from "../../config.json" with { type: "json" };
import sessions from "../../data/sessions.json" with { type: "json" };

const CACHE_MIN = 15;
const HISTORY_DAYS = 400;
const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept": "*/*",
};

// ---------- storage (Netlify Blobs, with in-memory fallback for local tests) ----------
let memory = null;
async function store() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const s = getStore("dashboard");
    return {
      get: async () => s.get("snapshot", { type: "json" }),
      set: async (v) => s.setJSON("snapshot", v),
    };
  } catch (e) {
    return { get: async () => memory, set: async (v) => { memory = v; } };
  }
}

async function get(url, ms = 7000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

// ---------- quotes ----------
export function changes(series, last) {
  // series: [[YYYY-MM-DD, close], ...] ascending. `last` = latest delayed price.
  const lastD = series[series.length - 1][0];
  const onOrBefore = (d) => { let v = null; for (const p of series) { if (p[0] <= d) v = p[1]; else break; } return v; };
  const iso = (d) => d.toISOString().slice(0, 10);
  const base = new Date(lastD + "T00:00:00Z");
  const wk = new Date(base); wk.setUTCDate(wk.getUTCDate() - 7);
  const mo = new Date(base); const day = mo.getUTCDate(); mo.setUTCDate(1); mo.setUTCMonth(mo.getUTCMonth() - 1);
  mo.setUTCDate(Math.min(day, new Date(Date.UTC(mo.getUTCFullYear(), mo.getUTCMonth() + 1, 0)).getUTCDate()));
  const prev = series.length > 1 ? series[series.length - 2][1] : null;
  const pct = (ref) => (ref ? Math.round((last / ref - 1) * 10000) / 100 : null);
  return { d: pct(prev), w: pct(onOrBefore(iso(wk))), m: pct(onOrBefore(iso(mo))), ytd: pct(onOrBefore(`${Number(lastD.slice(0, 4)) - 1}-12-31`)) };
}

export function parseYahoo(json) {
  const res = json && json.chart && json.chart.result && json.chart.result[0];
  if (!res || !res.timestamp) throw new Error("no data");
  const off = (res.meta && res.meta.gmtoffset) || 0;
  const closes = res.indicators.quote[0].close;
  const byDate = new Map();
  res.timestamp.forEach((t, i) => {
    if (closes[i] != null && isFinite(closes[i])) byDate.set(new Date((t + off) * 1000).toISOString().slice(0, 10), closes[i]);
  });
  const series = [...byDate.entries()];
  if (series.length < 2) throw new Error("too few points");
  const meta = res.meta || {};
  let last = typeof meta.regularMarketPrice === "number" ? meta.regularMarketPrice : series[series.length - 1][1];
  // make the last bar consistent with the latest delayed price
  series[series.length - 1] = [series[series.length - 1][0], last];
  return { series, last, currency: meta.currency || "", time: (meta.regularMarketTime || 0) * 1000 };
}

async function quote(ins) {
  const q = encodeURIComponent(ins.ticker);
  let err;
  for (const host of ["query1", "query2"]) {
    try {
      const { series, last, currency, time } = parseYahoo(JSON.parse(await get(`https://${host}.finance.yahoo.com/v8/finance/chart/${q}?range=2y&interval=1d`)));
      return {
        id: ins.id, label: ins.label, sub: ins.sub, decimals: ins.decimals, currency,
        last, lastDate: series[series.length - 1][0], time,
        change: changes(series, last),
        history: series.slice(-HISTORY_DAYS).map((p) => [p[0], Math.round(p[1] * 1e6) / 1e6]),
      };
    } catch (e) { err = e; }
  }
  throw err;
}

// ---------- news ----------
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

export function parseFeed(xml, source) {
  const items = [];
  for (const m of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)) {
    const b = m[0];
    const tag = (n) => { const x = b.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`)); return x ? decode(x[1]) : ""; };
    let title = tag("title");
    const src = tag("source");
    // Google News appends " - Source" (sometimes twice); strip repeatedly.
    const names = [src, source].filter(Boolean);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of names) {
        const suffix = " - " + n;
        if (title.length > suffix.length && title.endsWith(suffix)) { title = title.slice(0, -suffix.length).trim(); changed = true; }
      }
    }
    const ts = Date.parse(tag("pubDate") || tag("updated") || tag("published") || tag("dc:date"));
    if (title && !isNaN(ts)) items.push({ title, source, ts });
  }
  return items;
}

async function feeds(list) {
  const res = await Promise.allSettled(list.map((f) => get(f.url).then((x) => parseFeed(x, f.source))));
  const items = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const failed = res.filter((r) => r.status === "rejected").length;
  return { items, failed, total: list.length };
}

export function mergeNews(items, n) {
  const seen = new Set();
  const dayAgo = Date.now() - 864e5;
  return items.filter((i) => i.ts > dayAgo).sort((a, b) => b.ts - a.ts).filter((i) => {
    const k = i.title.toLowerCase().replace(/[^a-z0-9à-ÿ]/g, "");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, n);
}

async function newsGroup(g, n) {
  let r = await feeds(g.feeds);
  let items = mergeNews(r.items, n);
  if (items.length < Math.min(3, n) && g.fallback) {
    const fb = await feeds(g.fallback);
    items = mergeNews(r.items.concat(fb.items), n);
    r = { failed: r.failed + fb.failed, total: r.total + fb.total };
  }
  if (!items.length) throw new Error(`no headlines (${r.failed}/${r.total} feeds failed)`);
  return { id: g.id, title: g.title, items };
}

// ---------- sessions ----------
export function upcomingSessions(now) {
  const out = {};
  const until = now + 15 * 864e5;
  for (const [k, list] of Object.entries(sessions.markets)) {
    out[k] = list.filter((s) => s[1] > now - 864e5 && s[0] < until);
  }
  return out;
}

// ---------- build snapshot ----------
export async function build(prev) {
  const now = Date.now();
  const prevQ = new Map(((prev && prev.instruments) || []).map((i) => [i.id, i]));
  const prevN = new Map(((prev && prev.news) || []).map((g) => [g.id, g]));
  const errors = [];

  const [qs, ns] = await Promise.all([
    Promise.allSettled(cfg.instruments.map(quote)),
    Promise.allSettled(cfg.news.groups.map((g) => newsGroup(g, cfg.news.perGroup))),
  ]);

  const instruments = cfg.instruments.map((ins, i) => {
    if (qs[i].status === "fulfilled") return { ...qs[i].value, fetched: now };
    errors.push(`${ins.ticker}: ${qs[i].reason && qs[i].reason.message}`);
    const old = prevQ.get(ins.id);
    return old ? { ...old, label: ins.label, sub: ins.sub, decimals: ins.decimals, error: true }
      : { id: ins.id, label: ins.label, sub: ins.sub, decimals: ins.decimals, error: true, history: [], change: {} };
  });
  const news = cfg.news.groups.map((g, i) => {
    if (ns[i].status === "fulfilled") return { ...ns[i].value, fetched: now };
    errors.push(`news ${g.id}: ${ns[i].reason && ns[i].reason.message}`);
    const old = prevN.get(g.id);
    return old ? { ...old, error: true } : { id: g.id, title: g.title, items: [], error: true };
  });

  return {
    generated: now,
    instruments,
    news,
    sessions: upcomingSessions(now),
    sessionsCover: sessions.generated,
    location: cfg.location,
    night: cfg.night,
    solar: cfg.solar,
    rotation: cfg.rotation,
    errors,
  };
}

export default async (req) => {
  const s = await store();
  let prev = null;
  try { prev = await s.get(); } catch (e) { prev = null; }
  const force = new URL(req.url).searchParams.has("refresh");
  let snap = prev;
  const fresh = prev && Date.now() - prev.generated < CACHE_MIN * 60000;
  if (!fresh || force) {
    const next = await build(prev);
    const okQuotes = next.instruments.some((i) => !i.error);
    // never replace a good snapshot with a completely failed one
    if (okQuotes || !prev) {
      snap = next;
      try { await s.set(next); } catch (e) { /* storage unavailable: still serve */ }
    } else {
      snap = { ...prev, errors: next.errors, lastAttempt: Date.now() };
    }
  } else {
    snap = { ...prev, sessions: upcomingSessions(Date.now()) };
  }
  // ?lite leaves out the price history: the page fetches that only at (re)load and adds new prices itself.
  if (new URL(req.url).searchParams.has("lite")) {
    snap = { ...snap, instruments: (snap.instruments || []).map((i) => ({ ...i, history: undefined })) };
  }
  return new Response(JSON.stringify(snap), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
};

export const config = { path: "/api/data" };
