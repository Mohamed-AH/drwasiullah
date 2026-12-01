/* Guard: the site is ARABIC ONLY until the Sheikh asks otherwise (docs/i18n-plan.md, banner «ON HOLD»).
   Builds with the committed configuration (no env overrides) and proves that nothing of any other language is generated or shipped:
   no language folders, no hreflang, no switcher / hint / redirect script, no sitemap alternates, no assets of other languages — even when decoy files
   of another language sit in site/ (a draft translation must never be downloadable just because its file exists).
   The ONE English exception (2026-12-01, the Sheikh's team asked for it): an article may carry a translation supplied by the team, which becomes the single page
   /en/article/<id>/ plus an hreflang pair with its Arabic page. Nothing else of any other language may exist (the checks below allow exactly that and no more).
   usage: node tests/arabic_only.mjs */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
let bad = 0;
const check = (n, c, x = "") => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : "  " + String(x).slice(0, 300)}`); };
const cfg = JSON.parse(fs.readFileSync("site/i18n/langs.json", "utf8"));
check("site/i18n/langs.json is exactly Arabic only", JSON.stringify(cfg) === JSON.stringify({ enabled: ["ar"], indexed: ["ar"] }), JSON.stringify(cfg));
const decoys = ["site/i18n/qq.js", "site/data/bio.qq.json", "site/lang-qq.css"], made = [];
for (const f of decoys) if (!fs.existsSync(f)) { fs.writeFileSync(f, "DECOY"); made.push(f); }
const dist = fs.mkdtempSync(path.join(os.tmpdir(), "aronly-"));
try {
  const env = { ...process.env, DIST: dist }; delete env.LANGS; delete env.LANGS_INDEXED;
  execFileSync("node", ["scripts/build.mjs"], { env, stdio: "pipe" });
} finally { for (const f of made) fs.rmSync(f, { force: true }); }
const all = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? walk(f) : all.push(path.relative(dist, f).split(path.sep).join("/")); } })(dist);
const top = fs.readdirSync(dist);
const articlesFile = path.join(dist, "data", "articles.json"), translated = fs.existsSync(articlesFile) ? (JSON.parse(fs.readFileSync(articlesFile, "utf8")).articles || []).filter(a => a.translations && a.translations.en).map(a => a.id) : [];
const enPages = all.filter(f => /^en\//.test(f));
check("no language folders in dist/ except en/article/<id>/index.html for the articles the team translated", !top.some(x => /^(ur|xx|i18n)$/.test(x)) && (top.includes("en") ? top.length > 0 : true) && JSON.stringify(enPages.sort()) === JSON.stringify(translated.map(i => `en/article/${i}/index.html`).sort()), JSON.stringify([top.join(), enPages, translated]));
check("no dictionary, translated bio, language CSS or language fonts in dist/ (the English article page brings only art-en.css, js/art-en.js and the Noto Serif Latin fonts)", !all.some(f => /^i18n\/|^data\/bio\.[a-z]{2}\.json$|^lang-.*\.css$|^js\/lang-init\.js$|fonts\/(cardo|cormorant|noto-nastaliq)/.test(f)) && (translated.length > 0 || !all.some(f => /^art-en\.css$|^js\/art-en\.js$|noto-serif-latin/.test(f))), all.filter(f => /^i18n\/|bio\.[a-z]{2}\.json|^lang-|lang-init|cardo|cormorant|nastaliq/.test(f)).join());
check("decoy files of another language were not shipped", !all.some(f => /(^|\/)(qq\.js|bio\.qq\.json|lang-qq\.css)$/.test(f)));
const html = all.filter(f => f.endsWith(".html")), bodies = html.map(f => fs.readFileSync(path.join(dist, f), "utf8"));
const arabicPages = html.filter(f => !/^en\//.test(f)).map(f => fs.readFileSync(path.join(dist, f), "utf8"));
check(`${arabicPages.length} pages are Arabic: <html lang="ar" dir="rtl"> and nothing else; the ${enPages.length} English article page(s) are lang="en" dir="ltr"`, arabicPages.every(b => /^<!doctype html>\s*<html lang="ar" dir="rtl">/.test(b)) && enPages.every(f => /^<!doctype html>\s*<html lang="en" dir="ltr">/.test(fs.readFileSync(path.join(dist, f), "utf8"))));
const pairOnly = b => !/class="langs|lang-hint|lang-init|lang-ui|data-langs|data-indexed/.test(b) && [...b.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].every(m => ["ar", "en", "x-default"].includes(m[1]) && /^https:\/\/drwasiullah\.com\/(en\/)?article\/[a-z0-9-]+\/$/.test(m[2]));
check("no language switcher, hint or redirect script anywhere; hreflang only as the ar / en / x-default pair of a translated article", bodies.every(pairOnly) && !bodies.some(b => /hreflang/.test(b) && !/rel="alternate" hreflang/.test(b) && !/hreflang="(en|ar)"/.test(b)));
const sm = fs.readFileSync(path.join(dist, "sitemap.xml"), "utf8");
const smLocs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), smAlts = [...sm.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)];
check("sitemap: Arabic URLs; the only English URLs are /en/article/<translated id>/ and the only alternates are their ar / en / x-default pair", !smLocs.some(u => /\/ur\//.test(u)) && JSON.stringify(smLocs.filter(u => /\/en\//.test(u)).sort()) === JSON.stringify(translated.map(i => `https://drwasiullah.com/en/article/${i}/`).sort()) && smAlts.every(m => ["ar", "en", "x-default"].includes(m[1]) && /\/article\//.test(m[2])) && /<loc>https:\/\/drwasiullah\.com\/<\/loc>/.test(sm));
check("_redirects has no language prefixes", !/^\/(en|ur)\//m.test(fs.readFileSync(path.join(dist, "_redirects"), "utf8")));
fs.rmSync(dist, { recursive: true, force: true });
console.log(bad ? `\n${bad} FAILED` : "\nthe site is Arabic only");
process.exit(bad ? 1 : 0);
