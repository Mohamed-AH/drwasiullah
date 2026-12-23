/* The 24-hour channel player hooks: the #dj-live slot on the home page only, the /rebroadcast/mini.js script (deferred, before </body>) on every page type,
   the two CSP additions and nothing else changed in the CSP, no service worker, nothing in this repo claims /rebroadcast.   node scripts/build.mjs && node tests/rebroadcast_check.mjs */
import fs from "node:fs";
import path from "node:path";
const DIST = path.resolve("dist");
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };
const read = f => fs.readFileSync(path.join(DIST, f), "utf8");
const count = (h, s) => h.split(s).length - 1;
const SLOT = '<div id="dj-live"></div>', SCRIPT = '<script src="/rebroadcast/mini.js" defer></script>';

const home = read("index.html");
check("home page: the #dj-live slot exists exactly once, inside <main>, before the latest-lessons heading", count(home, SLOT) === 1 && home.indexOf(SLOT) > home.indexOf('<main id="app"') && home.indexOf(SLOT) < home.indexOf("أحدث المواد", home.indexOf(SLOT)) /* i18n-allow */ && home.indexOf(SLOT) < home.indexOf("</main>"));
const lessonDir = fs.readdirSync(path.join(DIST, "lesson")).find(d => fs.existsSync(path.join(DIST, "lesson", d, "index.html")));
const enDir = fs.existsSync(path.join(DIST, "en/article")) ? fs.readdirSync(path.join(DIST, "en/article"))[0] : null;
const pages = ["index.html", "404.html", "contact/index.html", "about/index.html", `lesson/${lessonDir}/index.html`, ...(enDir ? [`en/article/${enDir}/index.html`] : [])];
for (const f of pages) {
  const h = read(f), i = h.indexOf(SCRIPT);
  check(`${f}: the script tag exists exactly once, after the content and right before </body>`, count(h, SCRIPT) === 1 && i > h.indexOf("</main>") && h.slice(i + SCRIPT.length).trim().startsWith("</body>"), h.slice(-200));
  if (f !== "index.html") check(`${f}: no #dj-live slot outside the home page`, count(h, "dj-live") === 0);
}

/* CSP: exactly two additions */
const hdr = fs.readFileSync("site/_headers", "utf8"), line = hdr.split("\n").find(l => /^\s+Content-Security-Policy:/.test(l) && !l.includes("Report-Only"));
const csp = Object.fromEntries(line.replace(/^\s+Content-Security-Policy:\s*/, "").split(";").map(x => x.trim()).filter(Boolean).map(x => { const [k, ...v] = x.split(/\s+/); return [k, v]; }));
check("CSP media-src allows https://darsjeddah.com (and still the site's own audio host media.drwasiullah.com)", csp["media-src"].includes("https://darsjeddah.com") && csp["media-src"].includes("https://media.drwasiullah.com"), csp["media-src"].join(" "));
check("CSP connect-src allows the listener counter https://sheikhs-listeners.emah84.workers.dev", csp["connect-src"].includes("https://sheikhs-listeners.emah84.workers.dev"), csp["connect-src"].join(" "));
check("nothing else was widened: script-src, style-src, img-src, frame-src, default-src, object-src are unchanged", csp["script-src"].join(" ") === "'self' https://static.cloudflareinsights.com" && csp["default-src"].join() === "'self'" && csp["img-src"].join(" ") === "'self' https://i.ytimg.com data:" && csp["frame-src"].join() === "https://www.youtube-nocookie.com" && csp["object-src"].join() === "'none'" && csp["style-src"].join(" ") === "'self' 'unsafe-inline'", JSON.stringify(csp).slice(0, 300));
check("the listener host and darsjeddah.com appear only in those two directives", Object.entries(csp).every(([k, v]) => k === "media-src" || !v.some(x => /darsjeddah/.test(x))) && Object.entries(csp).every(([k, v]) => k === "connect-src" || !v.some(x => /sheikhs-listeners/.test(x))));
check("only one Content-Security-Policy rule exists (the /files/* rule removes it with «!»)", hdr.split("\n").filter(l => /^\s+Content-Security-Policy:/.test(l)).length === 1);

/* the script must stay reachable: no service worker, no redirect or header rule that swallows /rebroadcast */
check("no service worker in the site (sw.js absent, no registration in the scripts)", !fs.existsSync("site/sw.js") && !fs.existsSync(path.join(DIST, "sw.js")) && !/serviceWorker\.register/.test(fs.readFileSync("site/js/app.js", "utf8")));
const redir = fs.existsSync(path.join(DIST, "_redirects")) ? read("_redirects") : "";
check("_redirects has nothing for /rebroadcast", !/rebroadcast/.test(redir));
check("wrangler.jsonc does not route /rebroadcast to the Worker (the file is served from outside this repo)", !/rebroadcast/.test(fs.readFileSync("wrangler.jsonc", "utf8")));
console.log(bad ? `\n${bad} FAILED` : "\nall rebroadcast hook checks passed");
process.exit(bad ? 1 : 0);
