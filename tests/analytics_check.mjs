/* Usage counters: the public Worker's POST /api/event and the browser code that sends it (play after 30 s of real listening, download, video play).
   Run through tests/analytics_run.sh (local dev server of the PUBLIC site on :8788, seeded local D1). Fixtures: AUDIO_DIR/small.mp3 (>= 60 s). */
import { chromium } from "playwright";
import { execSync } from "node:child_process";

const BASE = process.env.BASE || "http://localhost:8788", PERSIST = process.env.PERSIST, DIR = process.env.AUDIO_DIR || "/tmp/aud";
const AUDIO = "tadrib-0001", VIDEO = process.env.VIDEO_ID;
let bad = 0;
const check = (name, cond, extra = "") => { if (!cond) bad++; console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : "  " + String(extra)}`); };
const rows = () => JSON.parse(execSync(`npx wrangler@4 d1 execute drwasiullah -c wrangler.jsonc --local --persist-to ${PERSIST} --json --command "select lesson_id, event, n from stats_daily order by lesson_id, event"`, { stdio: ["ignore", "pipe", "ignore"] }).toString())[0].results;
const send = (body, headers = {}) => fetch(BASE + "/api/event", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "sec-fetch-site": "same-origin", ...headers } });

/* the endpoint itself */
check("valid event: 204", (await send({ id: AUDIO, e: "play" })).status === 204);
check("same event again counts again", (await send({ id: AUDIO, e: "play" })).status === 204);
check("unknown lesson / bad id / bad kind / junk: 204 but not stored", [(await send({ id: "no-such-lesson", e: "play" })).status, (await send({ id: "a b", e: "play" })).status, (await send({ id: AUDIO, e: "hack" })).status, (await send("{not json")).status].every(s => s === 204));
check("cross-site refused (403)", (await send({ id: AUDIO, e: "play" }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" })).status === 403);
check("GET refused (405)", (await fetch(BASE + "/api/event")).status === 405);
check("oversized body refused", (await send("x".repeat(500), { "content-length": "500" })).status === 413);
let r = rows();
check("only the two valid plays were stored, summed in one row", r.length === 1 && r[0].lesson_id === AUDIO && r[0].event === "play" && r[0].n === 2, JSON.stringify(r));

/* the browser */
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const fs = await import("node:fs"); const mp3 = fs.readFileSync(`${DIR}/small.mp3`);
async function session(dnt) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (dnt) await ctx.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { value: "1" }));
  await ctx.route(/\.(mp3|m4a)(\?.*)?$/, route => route.fulfill({ status: 200, headers: { "content-type": "audio/mpeg", "content-length": String(mp3.length), "accept-ranges": "bytes", "access-control-allow-origin": "*" }, body: mp3 }));
  await ctx.route(/youtube|ytimg/, route => route.abort());
  const p = await ctx.newPage(); const events = [];
  p.on("request", q => { if (q.url().endsWith("/api/event")) events.push(q.postData()); });
  return { ctx, p, events };
}
let s = await session(false);
await s.p.goto(`${BASE}/lesson/${AUDIO}/`);
await s.p.waitForSelector("#aud");
await s.p.evaluate(() => { const a = document.getElementById("aud"); a.playbackRate = 8; a.play(); });
await s.p.waitForFunction(() => document.getElementById("aud").currentTime > 1, null, { timeout: 15000 });
check("no play event before 30 s are really listened", s.events.length === 0, s.events.join());
await s.p.evaluate(() => { const a = document.getElementById("aud"); a.currentTime = 40; });   // a jump forward must not count as listening
await s.p.waitForTimeout(1500);
check("seeking forward does not count as listening", s.events.length === 0, s.events.join());
await s.p.evaluate(() => { const a = document.getElementById("aud"); a.currentTime = 2; });
await s.p.waitForFunction(() => document.getElementById("aud").currentTime > 25, null, { timeout: 20000 }).catch(() => {});
await s.p.waitForTimeout(3000);
check("play event sent once after 30 s of listening", s.events.length === 1 && JSON.parse(s.events[0]).e === "play" && JSON.parse(s.events[0]).id === AUDIO, s.events.join());
await s.p.waitForTimeout(2500);
check("and never twice for the same page", s.events.length === 1, s.events.join());
await s.p.click("a[data-dl]");
await s.p.waitForTimeout(800);
check("download click sends a download event", s.events.some(x => JSON.parse(x).e === "download" && JSON.parse(x).id === AUDIO), s.events.join());
await s.ctx.close();

if (VIDEO) {
  s = await session(false);
  await s.p.goto(`${BASE}/lesson/${VIDEO}/`);
  await s.p.click(".lite-play");
  await s.p.waitForTimeout(800);
  check("video play button sends a watch event", s.events.length === 1 && JSON.parse(s.events[0]).e === "watch" && JSON.parse(s.events[0]).id === VIDEO, s.events.join());
  await s.ctx.close();
}

s = await session(true);                      // Do Not Track / Global Privacy Control browsers (Brave) are counted too: only an id and a kind are sent
await s.ctx.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true }));
await s.p.goto(`${BASE}/lesson/${AUDIO}/`); await s.p.waitForSelector("#aud");
await s.p.click("a[data-dl]"); await s.p.waitForTimeout(800);
check("Do Not Track / GPC browsers are counted, sending only id and kind", s.events.length === 1 && Object.keys(JSON.parse(s.events[0])).sort().join() === "e,id", s.events.join());
await s.ctx.close();

/* ---------- article counters: POST /api/aevent and the article pages (Arabic page, English page of the same article) ---------- */
const ART = process.env.ARTICLE_ID;
if (ART) {
  const arows = () => JSON.parse(execSync(`npx wrangler@4 d1 execute drwasiullah -c wrangler.jsonc --local --persist-to ${PERSIST} --json --command "select article_id, lang, event, n from article_stats order by lang, event"`, { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" }))[0].results;
  const asend = (body, headers = {}) => fetch(BASE + "/api/aevent", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "sec-fetch-site": "same-origin", ...headers } });
  check("article event: valid -> 204, and counted again the second time", (await asend({ a: ART, l: "ar", e: "read" })).status === 204 && (await asend({ a: ART, l: "ar", e: "read" })).status === 204 && (await asend({ a: ART, l: "en", e: "share_x" })).status === 204);
  const before = JSON.stringify(arows());
  const junk = [await asend({ a: "no-such-article", l: "ar", e: "read" }), await asend({ a: ART, l: "fr", e: "read" }), await asend({ a: ART, l: "ar", e: "hack" }), await asend({ a: "A B", l: "ar", e: "read" }), await asend("not json")];
  check("unknown article / bad language / bad kind / bad id / junk: 204 but nothing stored", junk.every(x => x.status === 204) && JSON.stringify(arows()) === before, before);
  check("cross-site refused (403), GET refused (405), oversized refused (413)", (await asend({ a: ART, l: "ar", e: "read" }, { "sec-fetch-site": "cross-site", origin: "https://evil.example" })).status === 403 && (await fetch(BASE + "/api/aevent")).status === 405 && (await asend("x".repeat(500), { "content-length": "500" })).status === 413);
  check("«view» is an accepted kind and is stored", (await asend({ a: ART, l: "ar", e: "view" })).status === 204 && (arows().find(x => x.lang === "ar" && x.event === "view") || {}).n === 1, JSON.stringify(arows()));
  const ar0 = arows();
  check("stored: ar read 2 in one row, en share_x 1, ar view 1 (languages are separate)", (ar0.find(x => x.lang === "ar" && x.event === "read") || {}).n === 2 && (ar0.find(x => x.lang === "en" && x.event === "share_x") || {}).n === 1 && ar0.length === 3, JSON.stringify(ar0));

  const b2 = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
  async function artSession() {
    const ctx = await b2.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
    await ctx.addInitScript(() => { navigator.share = async () => {}; window.print = () => {}; });          // the phone share sheet and the print dialog do not exist in headless Chromium
    await ctx.route(/wa\.me|t\.me|twitter\.com|facebook\.com|youtube|ytimg/, r => r.abort());
    const p = await ctx.newPage(), events = [];
    p.on("request", q => { if (q.url().endsWith("/api/aevent")) events.push(JSON.parse(q.postData())); });
    await p.clock.install();
    return { ctx, p, events };
  }
  const ALL = ["read", "share_native", "share_whatsapp", "share_telegram", "share_x", "share_facebook", "copy", "print"];
  for (const [lang, url] of [["ar", `/article/${ART}/`], ["en", `/en/article/${ART}/`]]) {
    const a = await artSession();
    await a.p.goto(BASE + url); await a.p.waitForSelector("[data-share]:not([hidden])");   // the page script has run (the Arabic page wires itself after its data loaded)
    await a.p.clock.runFor(20000);
    check(`${lang}: one «view» when the page opens, no «read» before 30 seconds`, a.events.length === 1 && a.events[0].e === "view" && a.events[0].l === lang && a.events[0].a === ART && Object.keys(a.events[0]).sort().join() === "a,e,l", JSON.stringify(a.events));
    await a.p.clock.runFor(12000);
    check(`${lang}: one «read» after 30 seconds, never twice`, a.events.length === 2 && a.events[1].e === "read" && a.events[1].l === lang && a.events[1].a === ART && Object.keys(a.events[1]).sort().join() === "a,e,l", JSON.stringify(a.events));
    await a.p.clock.runFor(40000);
    check(`${lang}: still one «view» and one «read» a minute later`, a.events.length === 2, JSON.stringify(a.events));
    await a.p.click("[data-share]");
    for (const n of ["whatsapp", "telegram", "x", "facebook"]) await a.p.click(`a.sh-${n}`, { noWaitAfter: true });
    await a.p.click("[data-copy]"); await a.p.click("[data-print]");
    await a.p.waitForTimeout(600);
    check(`${lang}: native share, WhatsApp, Telegram, X, Facebook, copy and print each send one event with the page language`, JSON.stringify(a.events.map(x => x.e).sort()) === JSON.stringify([...ALL, "view"].sort()) && a.events.every(x => x.l === lang && x.a === ART), JSON.stringify(a.events.map(x => x.e + ":" + x.l)));
    await a.ctx.close();
  }
  {
    const a = await artSession();
    await a.p.goto(BASE + `/article/${ART}/`); await a.p.waitForSelector("[data-share]:not([hidden])");
    await a.p.clock.runFor(10000);
    await a.p.click(".crumb a"); await a.p.waitForFunction(() => location.pathname === "/");   // client-side navigation away after 10 s
    await a.p.clock.runFor(60000);
    check("leaving the article before 30 seconds (client-side navigation) cancels the «read» (only the «view» was sent)", a.events.length === 1 && a.events[0].e === "view", JSON.stringify(a.events));
    await a.ctx.close();
  }
  const fin = arows(), nAr = e => (fin.find(x => x.lang === "ar" && x.event === e) || {}).n, nEn = e => (fin.find(x => x.lang === "en" && x.event === e) || {}).n;
  check("stored after the browser runs: every kind of event exists for both pages; Arabic reads 3 (2 direct + 1), English reads 1", [...ALL, "view"].every(e => nAr(e) >= 1 && nEn(e) >= 1) && nAr("read") === 3 && nEn("read") === 1 && nAr("view") >= 3, JSON.stringify(fin));
  await b2.close();
}
await browser.close();

r = rows();
const get = (id, e) => (r.find(x => x.lesson_id === id && x.event === e) || {}).n;
check("stored counts: play 3 (2 direct + 1 browser), download 2 (one from a DNT/GPC browser)", get(AUDIO, "play") === 3 && get(AUDIO, "download") === 2, JSON.stringify(r));
if (VIDEO) check("stored: watch 1", get(VIDEO, "watch") === 1, JSON.stringify(r));
if (bad) { console.error(`!! ${bad} failed`); process.exit(1); }
console.log("all analytics checks passed");
