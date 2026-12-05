// Phase 0 spikes S1 (quotes) and S2 (news), run on Netlify's servers.
// Open /api/spike in a browser; the plain-text report can be pasted back.

const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept": "*/*",
};

const INSTRUMENTS = [
  ["MSCI World", "IWDA.AS", ["iwda.nl", "iwda.uk"]],
  ["Emerging Markets", "EMIM.AS", ["emim.nl", "emim.uk"]],
  ["S&P 500", "^GSPC", ["^spx"]],
  ["Nasdaq 100", "^NDX", ["^ndx"]],
  ["Gold", "GC=F", ["gc.f", "xauusd"]],
  ["Brent", "BZ=F", ["cb.f"]],
  ["EUR/USD", "EURUSD=X", ["eurusd"]],
  ["Bitcoin", "BTC-EUR", ["btceur"]],
];

const NEWS = [
  ["Reuters (GN)", "https://news.google.com/rss/search?q=site:reuters.com+business+when:1d&hl=en-US&gl=US&ceid=US:en", true],
  ["Bloomberg (GN)", "https://news.google.com/rss/search?q=site:bloomberg.com+markets+when:1d&hl=en-US&gl=US&ceid=US:en", true],
  ["De Tijd (GN)", "https://news.google.com/rss/search?q=site:tijd.be+when:1d&hl=nl&gl=BE&ceid=BE:nl", true],
];

const TIJD_CANDIDATES = [
  "https://www.tijd.be/rss/top_stories.xml",
  "https://www.tijd.be/rss/nieuws.xml",
  "https://www.tijd.be/rss/markten_live.xml",
  "https://www.tijd.be/rss/ondernemen.xml",
  "https://www.tijd.be/rss/beleggen.xml",
  "https://www.tijd.be/rss",
  "https://www.tijd.be/feed",
];

async function get(url, ms = 7000) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), redirect: "follow" });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, status: 0, text: String(e && e.message || e), ms: Date.now() - t0 };
  }
}

// ---- change calculations (spec §5) ----
// series: [[ 'YYYY-MM-DD', close ], ...] ascending
export function changes(series) {
  const s = series.filter((p) => p[1] != null && isFinite(p[1]));
  if (s.length < 2) return null;
  const [lastD, last] = s[s.length - 1];
  const onOrBefore = (d) => {
    let v = null;
    for (const p of s) { if (p[0] <= d) v = p[1]; else break; }
    return v;
  };
  const shift = (iso, days, months) => {
    const d = new Date(iso + "T00:00:00Z");
    if (months) {
      const day = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - months);
      const dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      d.setUTCDate(Math.min(day, dim));
    }
    if (days) d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
  };
  const pct = (ref) => (ref ? Math.round((last / ref - 1) * 10000) / 100 : null);
  return {
    last, date: lastD, n: s.length,
    d: pct(s[s.length - 2][1]),
    w: pct(onOrBefore(shift(lastD, 7))),
    m: pct(onOrBefore(shift(lastD, 0, 1))),
    ytd: pct(onOrBefore(`${Number(lastD.slice(0, 4)) - 1}-12-31`)),
  };
}

export function parseYahoo(json) {
  const res = json && json.chart && json.chart.result && json.chart.result[0];
  if (!res) throw new Error((json && json.chart && json.chart.error && json.chart.error.description) || "no result");
  const off = (res.meta && res.meta.gmtoffset) || 0;
  const closes = res.indicators.quote[0].close;
  const series = res.timestamp.map((t, i) => [new Date((t + off) * 1000).toISOString().slice(0, 10), closes[i]]);
  // de-duplicate dates (Yahoo sometimes appends a live bar for today)
  const byDate = new Map(series.filter((p) => p[1] != null).map((p) => [p[0], p[1]]));
  return { series: [...byDate.entries()], meta: res.meta };
}

async function yahoo(ticker) {
  const q = encodeURIComponent(ticker);
  let r;
  for (const host of ["query1", "query2"]) {
    r = await get(`https://${host}.finance.yahoo.com/v8/finance/chart/${q}?range=2y&interval=1d`);
    if (r.ok) break;
  }
  if (!r.ok) return { error: `HTTP ${r.status} ${r.text.slice(0, 80)}`, ms: r.ms };
  try {
    const { series, meta } = parseYahoo(JSON.parse(r.text));
    return { c: changes(series), price: meta.regularMarketPrice, cur: meta.currency, ms: r.ms };
  } catch (e) {
    return { error: String(e.message || e).slice(0, 80), ms: r.ms };
  }
}

async function stooq(sym) {
  const r = await get(`https://stooq.com/q/d/l/?s=${encodeURIComponent(sym)}&i=d`);
  if (!r.ok || !r.text.startsWith("Date")) return { error: `HTTP ${r.status} ${r.text.slice(0, 60).replace(/\s+/g, " ")}` };
  const lines = r.text.trim().split("\n");
  return { n: lines.length - 1, last: lines[lines.length - 1] };
}

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

export function parseFeed(xml, stripSource) {
  const items = [];
  const re = /<(item|entry)\b[\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(xml))) {
    const b = m[0];
    const tag = (n) => { const x = b.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`)); return x ? decode(x[1]) : ""; };
    let title = tag("title");
    if (stripSource) title = title.replace(/\s+-\s+[^-]+$/, "");
    const ts = Date.parse(tag("pubDate") || tag("updated") || tag("published") || tag("dc:date"));
    items.push({ title, ts: isNaN(ts) ? null : ts });
  }
  return items;
}

async function feed(name, url, strip) {
  const r = await get(url);
  const items = r.ok ? parseFeed(r.text, strip) : [];
  const now = Date.now();
  const fresh = items.filter((i) => i.ts && now - i.ts < 864e5);
  const newest = items.reduce((a, i) => (i.ts && i.ts > a ? i.ts : a), 0);
  return {
    name, url, status: r.status, n: items.length, fresh: fresh.length,
    age: newest ? Math.round((now - newest) / 60000) + " min" : "n/a",
    pass: r.ok && fresh.length >= 5,
    top: items.filter((i) => i.ts).sort((a, b) => b.ts - a.ts).slice(0, 3),
    err: r.ok ? "" : r.text.slice(0, 60),
  };
}

const f = (v) => (v == null ? "-" : (v > 0 ? "+" : "") + v.toFixed(2));

export default async () => {
  const t0 = Date.now();
  const out = [];
  const p = (s = "") => out.push(s);

  const home = get("https://www.tijd.be/");
  const [ys, ss, ns, h] = await Promise.all([
    Promise.all(INSTRUMENTS.map((i) => yahoo(i[1]))),
    Promise.all(INSTRUMENTS.flatMap((i) => i[2].map((s) => stooq(s).then((r) => [i[0], s, r])))),
    Promise.all(NEWS.map((n) => feed(...n))),
    home,
  ]);
  const cands = [...TIJD_CANDIDATES];
  let adv = 0;
  if (h.ok) {
    for (const m of h.text.matchAll(/<link[^>]+type="application\/(?:rss|atom)\+xml"[^>]*>/g)) {
      const hm = m[0].match(/href="([^"]+)"/);
      if (!hm) continue;
      const u = hm[1].startsWith("/") ? "https://www.tijd.be" + hm[1] : hm[1];
      if (!cands.includes(u)) { cands.unshift(u); adv++; }
    }
  }
  const ts = await Promise.all(cands.map((u) => feed(u.replace("https://www.tijd.be", ""), u, false)));

  p(`TV dashboard spike report — ${new Date().toISOString()} — Netlify region: ${process.env.AWS_REGION || "?"}`);
  p("");
  p("== S1 Yahoo chart API (2y daily) ==");
  INSTRUMENTS.forEach((ins, i) => {
    const y = ys[i];
    if (y.error) p(`FAIL  ${ins[1].padEnd(9)} ${y.error}  (${y.ms} ms)`);
    else {
      const c = y.c;
      p(`PASS  ${ins[1].padEnd(9)} n=${c.n} last=${c.date} close=${c.last} live=${y.price} ${y.cur}  ` +
        `D ${f(c.d)}  W ${f(c.w)}  M ${f(c.m)}  YTD ${f(c.ytd)}  (${y.ms} ms)`);
    }
  });
  p("");
  p("== S1 Stooq CSV (fallback) ==");
  for (const [label, sym, r] of ss) p(r.error ? `FAIL  ${sym.padEnd(8)} ${r.error}` : `PASS  ${sym.padEnd(8)} n=${r.n} last: ${r.last}`);
  p("");
  p("== S2 Google News ==");
  const pf = (x) => {
    p(`${x.pass ? "PASS" : "FAIL"}  ${x.name}  HTTP ${x.status}  items=${x.n}  <24h=${x.fresh}  newest=${x.age} ${x.err}`);
    for (const t of x.top) p(`        ${new Date(t.ts).toISOString().slice(11, 16)}Z  ${t.title.slice(0, 100)}`);
  };
  ns.forEach(pf);
  p("");
  p(`== S2 De Tijd native RSS (homepage HTTP ${h.status}, advertised feeds: ${adv}) ==`);
  ts.forEach(pf);
  p("");
  p(`Total ${Date.now() - t0} ms`);
  return new Response(out.join("\n"), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
};

export const config = { path: "/api/spike" };
