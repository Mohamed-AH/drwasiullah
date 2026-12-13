/* /health (worker/index.js): the five checks (home, sitemap, data, media, d1), the "lessons" counts, 200 / 503, and that other routes are untouched.
   No Cloudflare needed: the assets binding, the database binding and the media fetch are stubs.     node --no-warnings tests/health_check.mjs */
import worker, { runChecks } from "../worker/index.js";

let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };

const loc = n => `<urlset>${"<url><loc>https://drwasiullah.com/x/</loc></url>".repeat(n)}</urlset>`;
const lessons = n => JSON.stringify({ lessons: Array.from({ length: n }, (_, i) => ({ id: "l" + i })) });
const assets = ({ audio = 2300, video = 950, sitemap = 3000, dataStatus = 200 } = {}) => ({
  fetch: async req => {
    const p = new URL(req.url).pathname;
    if (p === "/") return new Response("<html>الشيخ وصي الله بن محمد عباس</html>");
    if (p === "/sitemap.xml") return new Response(loc(sitemap));
    if (p === "/data/library.json") return new Response(dataStatus === 200 ? lessons(audio) : "oops", { status: dataStatus });
    if (p === "/catalogue.json") return new Response(lessons(video));
    return new Response("asset:" + p);
  },
});
const mediaOk = async () => new Response(null, { status: 206, headers: { "access-control-allow-origin": "https://www.drwasiullah.com" } });
const db = first => ({ prepare: sql => ({ first: () => (db.last = sql, first()) }) });

/* 1. everything passes */
let r = await runChecks({ ASSETS: assets(), DB: db(async () => ({ ok: 1 })) }, mediaOk);
check("five checks, in order: home, sitemap, data, media, d1", Object.keys(r.checks).join() === "home,sitemap,data,media,d1", Object.keys(r.checks).join());
check("d1 runs SELECT 1 AS ok and reports its time as «<n> ms»", db.last === "SELECT 1 AS ok" && r.checks.d1.ok === true && /^\d+ ms$/.test(r.checks.d1.detail), JSON.stringify(r.checks.d1));
check("status ok, and the body is {status, time, checks, lessons}", r.status === "ok" && Object.keys(r).join() === "status,time,checks,lessons" && !Number.isNaN(Date.parse(r.time)), JSON.stringify(r).slice(0, 200));
check("lessons = {audio: library.json count, video: catalogue.json count}", JSON.stringify(r.lessons) === '{"audio":2300,"video":950}', JSON.stringify(r.lessons));
check("the old four checks keep their shape ({ok, detail}) and the data detail is unchanged", Object.values(r.checks).every(c => c.ok === true && typeof c.detail === "string") && r.checks.data.detail === "2300 audio lessons, 950 video lessons" && Object.keys(r.checks.data).join() === "ok,detail");

/* 2. D1 failures make the whole answer «fail» (the other checks stay ok, lessons still reported because the data check passed) */
r = await runChecks({ ASSETS: assets(), DB: db(async () => { throw new Error("D1_ERROR: no such table"); }) }, mediaOk);
check("D1 throws -> status fail, d1 not ok with the error, the others untouched", r.status === "fail" && r.checks.d1.ok === false && /D1_ERROR: no such table/.test(r.checks.d1.detail) && ["home", "sitemap", "data", "media"].every(k => r.checks[k].ok), JSON.stringify(r.checks.d1));
check("...and lessons is still there (it depends only on the data check)", r.lessons && r.lessons.audio === 2300);
const t0 = Date.now();
r = await runChecks({ ASSETS: assets(), DB: db(() => new Promise(() => {})) }, mediaOk, 60);
check("D1 that never answers gives up at the timeout (here 60 ms) instead of hanging", r.status === "fail" && /no answer within/.test(r.checks.d1.detail) && Date.now() - t0 < 2000, JSON.stringify(r.checks.d1) + " " + (Date.now() - t0) + " ms");
r = await runChecks({ ASSETS: assets() }, mediaOk);
check("no DB binding -> d1 fails with «no DB binding»", r.status === "fail" && r.checks.d1.detail === "no DB binding", JSON.stringify(r.checks.d1));
r = await runChecks({ ASSETS: assets(), DB: db(async () => null) }, mediaOk);
check("an empty answer to SELECT 1 -> d1 fails", r.status === "fail" && r.checks.d1.ok === false && /unexpected/.test(r.checks.d1.detail), JSON.stringify(r.checks.d1));

/* 3. the data check fails -> no «lessons» in the body */
r = await runChecks({ ASSETS: assets({ audio: 100 }), DB: db(async () => ({ ok: 1 })) }, mediaOk);
check("too few lessons -> data fails, status fail, no «lessons» key", r.status === "fail" && r.checks.data.ok === false && !("lessons" in r), Object.keys(r).join());
r = await runChecks({ ASSETS: assets({ dataStatus: 500 }), DB: db(async () => ({ ok: 1 })) }, mediaOk);
check("library.json answering 500 -> no «lessons» key", r.checks.data.ok === false && !("lessons" in r), Object.keys(r).join());

/* 4. the route itself: 503 when a check fails, 200 when all pass, and nothing else changed */
globalThis.fetch = mediaOk;                                                              // the media check uses the global fetch inside the handler
const env = { ASSETS: { fetch: async req => (new URL(req.url).pathname === "/health" ? new Response("never") : assets().fetch(req)) }, DB: db(async () => { throw new Error("boom"); }) };
let res = await worker.fetch(new Request("https://drwasiullah.com/health"), env, {});
let body = await res.json();
check("GET /health with D1 down -> 503, JSON, status fail, no-store", res.status === 503 && body.status === "fail" && body.checks.d1.ok === false && /application\/json/.test(res.headers.get("content-type")) && res.headers.get("cache-control") === "no-store", res.status + " " + JSON.stringify(body).slice(0, 120));
res = await worker.fetch(new Request("https://drwasiullah.com/health/", { method: "HEAD" }), env, {});
check("HEAD /health/ answers 503 with no body (same remembered result)", res.status === 503 && (await res.text()) === "");
res = await worker.fetch(new Request("https://drwasiullah.com/library/"), env, {});
check("another path still goes straight to the static assets", res.status === 200 && (await res.text()) === "asset:/library/");
res = await worker.fetch(new Request("https://drwasiullah.com/api/event", { method: "GET" }), env, {});
check("/api/event is still answered by its own handler (405 for GET)", res.status === 405);

console.log(bad ? `\n${bad} FAILED` : "\nall health checks passed");
process.exit(bad ? 1 : 0);
