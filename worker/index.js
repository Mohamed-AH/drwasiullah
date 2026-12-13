// Cloudflare Worker that sits in front of the static site. It answers ONE route, /health, for uptime monitors (UptimeRobot etc.);
// every other path is served by the static assets exactly as before (wrangler.jsonc: assets.run_worker_first = ["/health"]).
//
//   GET/HEAD https://drwasiullah.com/health  ->  200 {"status":"ok",...}  when all five checks pass
//                                              503 {"status":"fail",...}  when any fails (so a plain "HTTP 200" monitor works too;
//                                                                         a keyword monitor can look for "status":"ok")
// The five checks: home (the page itself), sitemap, data (library.json and catalogue.json parse and hold a sane number of lessons),
// media (an audio file on media.drwasiullah.com answers AND allows the site's origin via CORS), d1 (the database binding answers `SELECT 1`;
// the admin portal, /api/event, /api/live and the counters all depend on it). When the data check passes the body also carries
// "lessons": {"audio": N, "video": N} (library.json / catalogue.json lesson counts) for dashboards. Results are remembered for 30 s so a
// burst of requests cannot hammer the sources. (www.drwasiullah.com is NOT checked here: a Worker that fetches another hostname of its own
// zone is sent to the plain origin and gets a 522. Monitor www with a separate external monitor, see docs/health-check.md.)
const SITE = "https://drwasiullah.com";
const MEDIA_SAMPLE = "https://media.drwasiullah.com/audio/f89d25796bd0c3c8.mp3";   // content-addressed, so this address never changes (Tadrib lesson 2)
const MEDIA_ORIGIN = "https://www.drwasiullah.com";                                   // an origin our CORS policy must allow
const TIMEOUT_MS = 8000, CACHE_MS = 30000;
let memo = null;

const timed = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
const raced = (p, ms) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`no answer within ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); };   // D1 calls take no AbortSignal: give up after the same timeout as the fetches
const guard = async fn => { try { return await fn(); } catch (e) { return { ok: false, detail: `${e.name || "Error"}: ${e.message || e}`.slice(0, 160) }; } };

export async function runChecks(env, fetcher = timed, timeoutMs = TIMEOUT_MS) {
  let lessons = null;                                                                  // set by the data check when it passes; left out of the body otherwise
  const [home, sitemap, data, media, d1] = await Promise.all([
    guard(async () => {
      const r = await env.ASSETS.fetch(new Request(SITE + "/")); const t = await r.text();
      return r.status === 200 && t.includes("وصي الله") /* i18n-allow */ ? { ok: true, detail: "200" } : { ok: false, detail: `HTTP ${r.status}${r.status === 200 ? ", expected text missing" : ""}` };
    }),
    guard(async () => {
      const r = await env.ASSETS.fetch(new Request(SITE + "/sitemap.xml")); const t = await r.text(); const n = t.split("<loc>").length - 1;
      return r.status === 200 && n >= 2000 ? { ok: true, detail: `${n} addresses` } : { ok: false, detail: `HTTP ${r.status}, ${n} addresses (expected >= 2000)` };
    }),
    guard(async () => {
      const [a, b] = await Promise.all([env.ASSETS.fetch(new Request(SITE + "/data/library.json")), env.ASSETS.fetch(new Request(SITE + "/catalogue.json"))]);
      if (a.status !== 200 || b.status !== 200) return { ok: false, detail: `HTTP ${a.status} / ${b.status}` };
      const lib = await a.json(), cat = await b.json(); const nl = (lib.lessons || []).length, nv = (cat.lessons || []).length;
      if (nl >= 2000 && nv >= 900) lessons = { audio: nl, video: nv };
      return nl >= 2000 && nv >= 900 ? { ok: true, detail: `${nl} audio lessons, ${nv} video lessons` } : { ok: false, detail: `${nl} audio lessons (expected >= 2000), ${nv} video lessons (expected >= 900)` };
    }),
    guard(async () => {
      const r = await fetcher(MEDIA_SAMPLE, { headers: { Range: "bytes=0-0", Origin: MEDIA_ORIGIN } });
      r.body && r.body.cancel();
      const cors = r.headers.get("access-control-allow-origin");
      if (r.status !== 200 && r.status !== 206) return { ok: false, detail: `HTTP ${r.status}` };
      if (cors !== MEDIA_ORIGIN && cors !== "*") return { ok: false, detail: "answers, but no CORS header (purge the Cloudflare cache; see docs/mirror-setup.md)" };
      return { ok: true, detail: `${r.status}, CORS ok` };
    }),
    guard(async () => {
      if (!env.DB) return { ok: false, detail: "no DB binding" };
      const t0 = Date.now(), row = await raced(env.DB.prepare("SELECT 1 AS ok").first(), timeoutMs);
      return row && row.ok === 1 ? { ok: true, detail: `${Date.now() - t0} ms` } : { ok: false, detail: "unexpected answer to SELECT 1" };
    }),
  ]);
  const checks = { home, sitemap, data, media, d1 };
  const body = { status: Object.values(checks).every(c => c.ok) ? "ok" : "fail", time: new Date().toISOString(), checks };
  if (data.ok && lessons) body.lessons = lessons;
  return body;
}

/* POST /api/event {id, e}: anonymous counters in D1 (table stats_daily). Same-origin only; only lessons that exist are counted; always answers 204
   (a failure to count must never show in the page). One upsert = one row written, far below D1's free 100k/day. Nothing about the visitor is kept. */
const EVENTS = ["play", "download", "watch"];
async function countEvent(request, env, url) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const origin = request.headers.get("origin");
  let same = request.headers.get("sec-fetch-site") === "same-origin";
  if (!same && origin) { try { same = new URL(origin).host === url.host; } catch { /* malformed */ } }
  if (!same) return new Response(null, { status: 403 });
  try {
    if (+request.headers.get("content-length") > 300) return new Response(null, { status: 413 });
    const b = JSON.parse(await request.text());
    if (b && typeof b.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(b.id) && EVENTS.includes(b.e) && env.DB) {
      const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);      // Makkah calendar day
      await env.DB.prepare("INSERT INTO stats_daily (day, lesson_id, event, n) SELECT ?1, ?2, ?3, 1 WHERE EXISTS (SELECT 1 FROM lessons WHERE id = ?2) ON CONFLICT (day, lesson_id, event) DO UPDATE SET n = n + 1")
        .bind(day, b.id, b.e).run();
    }
  } catch (e) { console.error("count failed:", e && e.message); }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/* POST /api/aevent {a, l, e}: anonymous article counters (table article_stats): a = article id, l = "ar" | "en" (which page), e = view (page opened) | read (30 s on the page) | copy | print | share_*.
   Same rules as /api/event: same-origin only, only articles that are published (ids come from the static /data/articles.json, cached 5 min per isolate), always 204, nothing about the visitor is kept. */
const AEVENTS = ["view", "read", "copy", "print", "share_native", "share_whatsapp", "share_telegram", "share_x", "share_facebook"];
let ARTICLE_IDS = { at: 0, ids: new Set() };
async function articleIds(env, url) {
  if (Date.now() - ARTICLE_IDS.at < 300e3 && ARTICLE_IDS.at) return ARTICLE_IDS.ids;
  try {
    const r = await env.ASSETS.fetch(new Request(url.origin + "/data/articles.json"));
    const d = r.ok ? await r.json() : null;
    ARTICLE_IDS = { at: Date.now(), ids: new Set(((d && d.articles) || []).map(a => a && a.id).filter(i => typeof i === "string")) };
  } catch { ARTICLE_IDS = { at: Date.now() - 240e3, ids: ARTICLE_IDS.ids }; }                       // keep the old list and retry in a minute
  return ARTICLE_IDS.ids;
}
async function countArticleEvent(request, env, url) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const origin = request.headers.get("origin");
  let same = request.headers.get("sec-fetch-site") === "same-origin";
  if (!same && origin) { try { same = new URL(origin).host === url.host; } catch { /* malformed */ } }
  if (!same) return new Response(null, { status: 403 });
  try {
    if (+request.headers.get("content-length") > 300) return new Response(null, { status: 413 });
    const b = JSON.parse(await request.text());
    if (b && typeof b.a === "string" && /^[a-z0-9][a-z0-9-]{1,59}$/.test(b.a) && (b.l === "ar" || b.l === "en") && AEVENTS.includes(b.e) && env.DB && (await articleIds(env, url)).has(b.a)) {
      const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
      await env.DB.prepare("INSERT INTO article_stats (day, article_id, lang, event, n) VALUES (?1, ?2, ?3, ?4, 1) ON CONFLICT (day, article_id, lang, event) DO UPDATE SET n = n + 1").bind(day, b.a, b.l, b.e).run();
    }
  } catch (e) { console.error("article count failed:", e && e.message); }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/* GET /api/live: what changes without a rebuild (banners, announcements, schedule notices), from D1, cached 60 s per edge location so visitors do not touch the
   database. Plain JSON, no personal data. Any failure answers an empty document (the site simply shows nothing). `LIVE_TTL` (seconds) can be lowered in tests. */
async function liveDoc(env) {
  const all = sql => env.DB.prepare(sql).all().then(r => r.results);
  const [banners, announcements, notices] = await Promise.all([
    all("SELECT id, text, link, kind, dismissible FROM banners WHERE active = 1 AND (starts_at IS NULL OR starts_at <= datetime('now')) AND (ends_at IS NULL OR ends_at > datetime('now')) ORDER BY id DESC LIMIT 3"),
    all("SELECT id, title, body, link, link_label, pinned, COALESCE(publish_at, created_at) AS at FROM announcements WHERE status = 'published' AND (publish_at IS NULL OR publish_at <= datetime('now')) ORDER BY pinned DESC, COALESCE(publish_at, created_at) DESC, id DESC LIMIT 20"),
    all("SELECT slot, day, kind, note FROM schedule_notices WHERE day >= date('now', '+3 hours') ORDER BY day, id LIMIT 50"),
  ]);
  return { banners, announcements, notices };
}
async function live(request, env, ctx, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const ttl = env.LIVE_TTL === undefined ? 60 : Math.max(0, Number(env.LIVE_TTL) || 0);
  const key = new Request(url.origin + "/api/live");              // one cache entry whatever the query string
  const cache = ttl && typeof caches !== "undefined" ? caches.default : null;
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  let doc = { banners: [], announcements: [], notices: [] }, ok = true;
  try { if (env.DB) doc = await liveDoc(env); } catch (e) { ok = false; console.error("live failed:", e && e.message); }
  const res = new Response(request.method === "HEAD" ? null : JSON.stringify(doc), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${ok ? ttl : 10}`, "x-robots-tag": "noindex" } });
  if (cache && ok) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

import { handleContact } from "./contact.mjs";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/live") return live(request, env, ctx, url);
    if (url.pathname === "/api/event") return countEvent(request, env, url);
    if (url.pathname === "/api/aevent") return countArticleEvent(request, env, url);
    if (url.pathname === "/api/contact") return handleContact(request, env, url);
    if (url.pathname !== "/health" && url.pathname !== "/health/") return env.ASSETS.fetch(request);
    if (!memo || Date.now() - memo.at > CACHE_MS) memo = { at: Date.now(), body: await runChecks(env) };
    const body = memo.body;
    return new Response(request.method === "HEAD" ? null : JSON.stringify(body), {
      status: body.status === "ok" ? 200 : 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
    });
  },
};
