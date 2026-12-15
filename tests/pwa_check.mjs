/* Home-screen icon + web app manifest: every page type carries the tags, the manifest and the icons are right (sizes, opaque Apple icon, maskable safe zone),
   Chromium finds no installability error, and the theme-color follows the theme. No service worker on purpose (docs/pwa-icons.md).
     node scripts/build.mjs && node tests/pwa_check.mjs */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";
import { STAR_TIP, SAFE_RADIUS } from "../scripts/make_icons.mjs";

const DIST = path.resolve("dist");
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
const read = f => fs.readFileSync(path.join(DIST, f));
const png = f => { const b = read(f); return b.subarray(1, 4).toString() === "PNG" ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], colour: b[25] } : null; };   // IHDR: colour type 2 = RGB (no alpha), 6 = RGBA

const man = JSON.parse(read("manifest.webmanifest"));
check("manifest: id, name, short_name, lang ar / dir rtl, start_url and scope /, standalone", man.id === "/" && man.name && man.short_name === "موقع الشيخ وصي الله" && man.lang === "ar" && man.dir === "rtl" && man.start_url === "/" && man.scope === "/" && man.display === "standalone", JSON.stringify(man).slice(0, 200));
check("manifest: colours are the site's parchment", man.background_color === "#f1e5c8" && man.theme_color === "#f1e5c8");
for (const i of man.icons) { const p = png(i.src.slice(1)); check(`manifest icon ${i.src} (${i.purpose}) really is ${i.sizes}, png`, p && `${p.w}x${p.h}` === i.sizes && i.type === "image/png", JSON.stringify(p)); }
check("manifest has a maskable icon and 'any' icons of 192 and 512", man.icons.some(i => i.purpose === "maskable" && i.sizes === "512x512") && ["192x192", "512x512"].every(s => man.icons.some(i => i.purpose === "any" && i.sizes === s)));
check("manifest: no icon lists «any maskable» together (they would be cropped wrongly)", man.icons.every(i => i.purpose === "any" || i.purpose === "maskable"));

const ap = png("apple-touch-icon.png");
check("apple-touch-icon.png is 180x180 and OPAQUE (RGB, no alpha: iOS paints transparency black)", ap && ap.w === 180 && ap.h === 180 && ap.colour === 2, JSON.stringify(ap));
check("the maskable star stays inside the 80 % safe circle", STAR_TIP <= SAFE_RADIUS, `${STAR_TIP} > ${SAFE_RADIUS}`);
const ico = read("favicon.ico");
check("favicon.ico holds 32 and 48 px images", ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) === 2 && ico[6] === 32 && ico[22] === 48);
check("favicon.svg is a valid svg with the red field", /<svg[^>]+viewBox/.test(read("favicon.svg").toString()) && read("favicon.svg").toString().includes("#a8321f"));

/* the tags on every kind of page: home, a section, a lesson, contact, the English article page, the 404 page */
const lessonDir = fs.readdirSync(path.join(DIST, "lesson")).find(d => fs.existsSync(path.join(DIST, "lesson", d, "index.html")));
const enDir = fs.existsSync(path.join(DIST, "en/article")) ? fs.readdirSync(path.join(DIST, "en/article"))[0] : null;
const pages = ["index.html", "contact/index.html", "404.html", `lesson/${lessonDir}/index.html`, ...(enDir ? [`en/article/${enDir}/index.html`] : [])];
const one = (h, re) => (h.match(re) || []).length;
for (const f of pages) {
  const h = read(f).toString();
  const ok = one(h, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/g) === 1 && one(h, /<link rel="manifest" href="\/manifest\.webmanifest">/g) === 1
    && one(h, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/g) === 1 && one(h, /<link rel="icon" href="\/favicon\.ico" sizes="32x32">/g) === 1
    && one(h, /<meta name="apple-mobile-web-app-capable" content="yes">/g) === 1 && one(h, /<meta name="mobile-web-app-capable" content="yes">/g) === 1
    && one(h, /<meta name="apple-mobile-web-app-status-bar-style" content="default">/g) === 1 && h.includes(`<meta name="apple-mobile-web-app-title" content="${man.short_name}">`)
    && /<meta id="m-theme" name="theme-color"/.test(h) && !/\{\{|undefined/.test(h.slice(0, h.indexOf("</head>")));
  check(`${f}: icon, manifest and iOS web-app tags present exactly once; label = short_name`, ok);
}
const hdr = fs.readFileSync("site/_headers", "utf8");
check("_headers: the manifest has its content type, icons are cached for a day (not immutable: the file names do not change)", /\/manifest\.webmanifest\n\s+Content-Type: application\/manifest\+json/.test(hdr) && /\/apple-touch-icon\.png\n\s+Cache-Control: public, max-age=86400\n/.test(hdr) && !/icons\/\*\n\s+Cache-Control:[^\n]*immutable/.test(hdr));

/* in a real browser */
const server = http.createServer((q, r) => {
  let f = path.join(DIST, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (f.endsWith("/") || (fs.existsSync(f) && fs.statSync(f).isDirectory())) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  const ext = path.extname(f), type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2" }[ext] || "application/octet-stream";
  r.writeHead(200, { "content-type": type }); r.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, r)); const BASE = "http://localhost:" + server.address().port;
const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
await page.goto(BASE + "/"); await page.waitForLoadState("networkidle");
const cdp = await ctx.newCDPSession(page);
const { installabilityErrors: errors } = await cdp.send("Page.getInstallabilityErrors");
const real = errors.filter(e => !/service-worker/i.test(e.errorId));                  // a service worker is deliberately not used
check("Chromium: no installability error caused by the manifest or icons", real.length === 0, JSON.stringify(errors));
const am = await cdp.send("Page.getAppManifest");
check("Chromium parses the manifest without errors and sees the three icons", (am.errors || []).length === 0 && JSON.parse(am.data).icons.length === 3, JSON.stringify(am.errors));
const meta = () => page.evaluate(() => document.getElementById("m-theme").getAttribute("content"));
check("theme-color starts parchment (light)", (await meta()) === "#f1e5c8", await meta());
await page.click("#theme"); check("the theme button turns theme-color to the dark ink (#0f131b)", (await meta()) === "#0f131b", await meta());
await page.reload(); await page.waitForLoadState("networkidle");
check("a saved dark theme sets the dark theme-color before first paint", (await meta()) === "#0f131b", await meta());
const dark = await b.newContext({ colorScheme: "dark" }).then(c => c.newPage()); await dark.goto(BASE + "/");
check("a dark OS preference without a saved choice also gets the dark theme-color", (await dark.evaluate(() => document.getElementById("m-theme").getAttribute("content"))) === "#0f131b");
await b.close(); server.close();
console.log(bad ? `\n${bad} FAILED` : "\nall PWA checks passed");
process.exit(bad ? 1 : 0);
