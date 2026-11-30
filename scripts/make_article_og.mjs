#!/usr/bin/env node
/* Share pictures for articles and fatwas: site/og/article/<id>.png (1200×630), drawn from the site's own fonts, shown when the link is pasted into
   WhatsApp, Telegram, X, Facebook… Reads site/data/articles.json (published items), skips an item whose title/kind did not change (site/og/article/manifest.json
   keeps a hash), so a Publish only redraws what is new. Run by .github/workflows/publish.yml (continue-on-error: a missing picture falls back to the default one at build time).
     node scripts/make_article_og.mjs [--site site]     needs Playwright + Chromium */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const i = process.argv.indexOf("--site"), SITE = path.resolve(i < 0 ? path.join(ROOT, "site") : process.argv[i + 1]);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const file = path.join(SITE, "data", "articles.json");
if (!fs.existsSync(file)) { console.log("no articles.json: nothing to draw"); process.exit(0); }
const articles = (JSON.parse(fs.readFileSync(file, "utf8")).articles || []).filter(a => a && /^[a-z0-9][a-z0-9-]{1,59}$/.test(a.id) && a.title);
/* one picture per article (Arabic card) and one more, in English, for every article the team translated (<id>-en.png) */
const list = articles.flatMap(a => [{ id: a.id, title: a.title, kind: a.kind, lang: "ar" }, ...(a.translations && a.translations.en && a.translations.en.title ? [{ id: a.id + "-en", title: a.translations.en.title, kind: a.kind, lang: "en" }] : [])]);
const dir = path.join(SITE, "og", "article"), mf = path.join(dir, "manifest.json");
fs.mkdirSync(dir, { recursive: true });
let manifest = {}; try { manifest = JSON.parse(fs.readFileSync(mf, "utf8")); } catch { /* first run */ }
let pruned = false;
for (const k of Object.keys(manifest)) if (!list.some(a => a.id === k)) { delete manifest[k]; fs.rmSync(path.join(dir, k + ".png"), { force: true }); pruned = true; }   // an unpublished article loses its picture
if (pruned) fs.writeFileSync(mf, JSON.stringify(manifest, null, 1) + "\n");
const hash = a => crypto.createHash("sha1").update(JSON.stringify([a.title, a.kind || "fatwa", a.lang, "v2"])).digest("hex").slice(0, 12);
const todo = list.filter(a => manifest[a.id] !== hash(a) || !fs.existsSync(path.join(dir, a.id + ".png")));
if (!todo.length) { console.log(`all ${list.length} share pictures are up to date`); process.exit(0); }

const { chromium } = await import("playwright");
const fonts = pathToFileURL(path.join(SITE, "fonts")).href;
const size = t => t.length > 120 ? 54 : t.length > 80 ? 62 : t.length > 50 ? 72 : 84;                // long titles get smaller type so they always fit
const pageEn = a => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Serif;font-weight:700;src:url(${fonts}/noto-serif-latin-700-normal.woff2)}
@font-face{font-family:Serif;font-weight:400;src:url(${fonts}/noto-serif-latin-400-normal.woff2)}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;direction:ltr;position:relative;overflow:hidden;color:#2b1d12;background:radial-gradient(900px 420px at 50% -10%,rgba(214,169,58,.35),transparent 70%),#f6efe0}
.frame{position:absolute;inset:26px;border:2px solid #a8791c;outline:1px solid #a8791c;outline-offset:8px}
.tag{position:absolute;top:62px;width:100%;text-align:center;font:700 30px Serif;color:#a8321f;letter-spacing:3px;text-transform:uppercase}
.seal{position:absolute;top:116px;left:50%;margin-left:-26px;width:52px;height:52px}.seal i,.seal b{position:absolute;inset:6px;background:#a8321f;border-radius:5px}.seal b{transform:rotate(45deg)}
.t{position:absolute;top:196px;left:90px;right:90px;height:270px;display:flex;align-items:center;justify-content:center;text-align:center;font:700 ${a.title.length > 140 ? 40 : a.title.length > 100 ? 46 : a.title.length > 60 ? 54 : 64}px/1.3 Serif}
.who{position:absolute;top:490px;width:100%;text-align:center;font:400 28px Serif;color:#5b4630}
.url{position:absolute;bottom:50px;width:100%;text-align:center;font:700 24px Serif;color:#a8791c;letter-spacing:2px}
</style><div class="frame"></div><div class="tag">${a.kind === "article" ? "Article" : "Fatwa"}</div><div class="seal"><i></i><b></b></div>
<div class="t"><span>${esc(a.title)}</span></div><div class="who">Official Website of Shaykh Wasiullah ibn Muhammad Abbas</div><div class="url">drwasiullah.com</div>`;
const page_ = a => a.lang === "en" ? pageEn(a) : `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Aref;font-weight:700;src:url(${fonts}/aref-ruqaa-arabic-700-normal.woff2)}
@font-face{font-family:Aref;font-weight:400;src:url(${fonts}/aref-ruqaa-arabic-400-normal.woff2)}
@font-face{font-family:Naskh;font-weight:500;src:url(${fonts}/noto-naskh-arabic-arabic-500-normal.woff2)}
@font-face{font-family:Kufi;font-weight:600;src:url(${fonts}/reem-kufi-arabic-600-normal.woff2)}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;direction:rtl;position:relative;overflow:hidden;color:#2b1d12;background:radial-gradient(900px 420px at 50% -10%,rgba(214,169,58,.35),transparent 70%),#f6efe0}
.frame{position:absolute;inset:26px;border:2px solid #a8791c;outline:1px solid #a8791c;outline-offset:8px}
.tag{position:absolute;top:64px;width:100%;text-align:center;font:600 34px Kufi;color:#a8321f}
.seal{position:absolute;top:116px;left:50%;margin-left:-26px;width:52px;height:52px}.seal i,.seal b{position:absolute;inset:6px;background:#a8321f;border-radius:5px}.seal b{transform:rotate(45deg)}
.t{position:absolute;top:196px;left:90px;right:90px;height:270px;display:flex;align-items:center;justify-content:center;text-align:center;font:700 ${size(a.title)}px/1.45 Aref}
.who{position:absolute;top:488px;width:100%;text-align:center;font:500 32px Naskh;color:#5b4630}
.url{position:absolute;bottom:50px;width:100%;text-align:center;font:600 26px Naskh;color:#a8791c;letter-spacing:2px;direction:ltr}
</style><div class="frame"></div><div class="tag">${a.kind === "article" ? "مقال" : "فتوى"}</div><div class="seal"><i></i><b></b></div>
<div class="t"><span>${esc(a.title)}</span></div><div class="who">الموقع الرسمي للشيخ وصي الله بن محمد عباس حفظه الله</div><div class="url">drwasiullah.com</div>`;

const exe = process.env.PLAYWRIGHT_CHROMIUM || (fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const a of todo) {
  const tmp = path.join(os.tmpdir(), `og-${a.id}.html`); fs.writeFileSync(tmp, page_(a));
  await page.goto(pathToFileURL(tmp).href); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(dir, a.id + ".png") }); fs.rmSync(tmp, { force: true });
  manifest[a.id] = hash(a); console.log("drew", a.id);
}
await browser.close();
fs.writeFileSync(mf, JSON.stringify(manifest, null, 1) + "\n");
