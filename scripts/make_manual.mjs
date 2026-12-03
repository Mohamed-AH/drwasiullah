/* Builds the admin manual as a phone-size PDF (RTL Arabic, the site's fonts) from docs/manual/<name>.md.
     node scripts/make_manual.mjs [source.md] [out.pdf] [--a4]
   --a4: A4 pages (for runbooks read at a computer, with code blocks) instead of the 100 x 178 mm phone pages. A source named *.en.md is set left-to-right.
   The markdown subset is small on purpose (headings, bold, `code`, - lists, «١.» steps, - [ ] checklists, ---), so no converter library is needed.
   Needs Playwright + Chromium (see CLAUDE.md). The page is 100 x 178 mm: it reads at full width on a phone without zooming. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const ARGS = process.argv.slice(2).filter(a => !a.startsWith("--")), A4 = process.argv.includes("--a4");
const SRC = path.resolve(ARGS[0] || "docs/manual/admin-manual.ar.md");
const OUT = path.resolve(ARGS[1] || SRC.replace(/\.md$/, ".pdf"));
const EN = /\.en\.md$/.test(SRC);
const FONTS = pathToFileURL(path.resolve("site/fonts")) + "/";
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = s => esc(s).replace(/`([^`]+)`/g, '<code dir="ltr">$1</code>').replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
const hijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-arab", { day: "numeric", month: "long", year: "numeric" }).format(new Date()).replace(/\s*هـ?$/, "") + " هـ";
const lines = fs.readFileSync(SRC, "utf8").replace("{{DATE}}", hijri).split(/\r?\n/);

let html = "", list = null, para = [], toc = [], n = 0, open = { h2: false, h3: false }, code = null;
const flush = () => { if (para.length) { html += `<p>${inline(para.join(" "))}</p>`; para = []; } if (list) { html += `</${list}>`; list = null; } };
const startList = tag => { if (list !== tag) { flush(); html += `<${tag}>`; list = tag; } };
const closeCard = () => { if (open.h3) { html += "</section>"; open.h3 = false; } };
const closePart = () => { closeCard(); if (open.h2) { html += "</div>"; open.h2 = false; } };
let title = "";
for (const raw of lines) {
  const l = raw.trimEnd();
  let m;
  if (code) { if (/^```/.test(l)) { html += `<pre dir="ltr">${esc(code.join("\n"))}</pre>`; code = null; } else code.push(raw); continue; }
  if (/^```/.test(l)) { flush(); code = []; continue; }
  if (!l.trim()) { flush(); continue; }
  if ((m = /^# (.+)$/.exec(l))) { flush(); title = m[1]; html += `<header class="cover"><div class="seal"></div><h1>${inline(m[1])}</h1>`; continue; }
  if (/^---$/.test(l)) { flush(); if (!open.h2 && html.includes('class="cover"') && !html.includes("</header>")) html += "</header>"; continue; }
  if ((m = /^## (.+)$/.exec(l))) { flush(); if (html.includes('class="cover"') && !html.includes("</header>")) html += "</header>"; closePart(); const id = "p" + ++n; toc.push({ id, t: m[1], lvl: 2 }); html += `<div class="part"><h2 id="${id}">${inline(m[1])}</h2>`; open.h2 = true; continue; }
  if ((m = /^### (.+)$/.exec(l))) { flush(); closeCard(); const id = "p" + ++n; toc.push({ id, t: m[1], lvl: 3 }); html += `<section class="card"><h3 id="${id}">${inline(m[1])}</h3>`; open.h3 = true; continue; }
  if ((m = /^- \[ \] (.+)$/.exec(l))) { startList("ul class=\"check\""); html += `<li>${inline(m[1])}</li>`; continue; }
  if ((m = /^- (.+)$/.exec(l))) { startList("ul"); html += `<li>${inline(m[1])}</li>`; continue; }
  if ((m = /^([١-٩][٠-٩]*|[1-9][0-9]*)\. (.+)$/.exec(l))) { startList("ol"); html += `<li data-n="${m[1]}">${inline(m[2])}</li>`; continue; }
  if (list && /^\s+\S/.test(raw)) { html = html.replace(/<\/li>$/, ` ${inline(raw.trim())}</li>`); continue; }
  flush(); para.push(l);
}
flush(); closePart();
if (html.includes('class="cover"') && !html.includes("</header>")) html += "</header>";
html = html.replace(/<ol>/g, '<ol class="steps">').replace(/<\/ul class="check">/g, "</ul>");

const tocHtml = `<nav class="toc"><h2 class="toc-h">${EN ? "Contents" : "المحتويات"}</h2>${toc.map(x => `<a class="l${x.lvl}" href="#${x.id}">${inline(x.t)}</a>`).join("")}</nav>`;
html = html.replace("</header>", "</header>" + tocHtml);

const css = `
@font-face{font-family:Naskh;src:url(${FONTS}noto-naskh-arabic-arabic-400-normal.woff2);font-weight:400}
@font-face{font-family:Naskh;src:url(${FONTS}noto-naskh-arabic-arabic-500-normal.woff2);font-weight:500}
@font-face{font-family:Naskh;src:url(${FONTS}noto-naskh-arabic-arabic-700-normal.woff2);font-weight:700}
@font-face{font-family:Kufi;src:url(${FONTS}reem-kufi-arabic-600-normal.woff2);font-weight:600}
@font-face{font-family:Kufi;src:url(${FONTS}reem-kufi-arabic-700-normal.woff2);font-weight:700}
@font-face{font-family:Latin;src:url(${FONTS}noto-serif-latin-400-normal.woff2);font-weight:400}
@font-face{font-family:Latin;src:url(${FONTS}noto-serif-latin-700-normal.woff2);font-weight:700}
@font-face{font-family:Ruqaa;src:url(${FONTS}aref-ruqaa-arabic-700-normal.woff2);font-weight:700}
@page{size:${A4 ? "A4" : "100mm 178mm"};margin:${A4 ? "16mm 16mm 18mm" : "9mm 7mm 11mm"}}
:root{--ink:#241a10;--ink2:#5a4a38;--paper:#fbf5e6;--card:#f3e8cc;--rule:#d8c79c;--rubric:#9a2a1c;--gold:#9a7418}
*{box-sizing:border-box}
html{direction:${EN ? "ltr" : "rtl"};-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:var(--paper);color:var(--ink);font:500 ${A4 ? "10.5pt/1.75" : "11pt/1.8"} ${EN ? "Latin,Naskh" : "Naskh"},serif;letter-spacing:0}
.cover{min-height:140mm;display:flex;flex-direction:column;justify-content:center;text-align:center;gap:8mm;break-after:page}
.seal{width:18mm;height:18mm;margin:0 auto;background:var(--rubric);transform:rotate(45deg) scale(.72)}
.cover h1{margin:0;font:700 31pt/1.5 Ruqaa,Naskh,serif;color:var(--ink)}
.cover p{margin:0;font-size:12pt;color:var(--ink2)}
.cover p:first-of-type strong{font:700 13pt/1.9 Naskh,serif;color:var(--rubric)}
.toc{margin-bottom:4mm}
.toc-h{font:700 17pt/1.5 Naskh,serif;color:var(--rubric);margin:0 0 4mm;padding-bottom:2mm;border-bottom:.5mm solid var(--gold)}
.toc a{display:block;color:var(--ink);text-decoration:none;font-size:11pt;line-height:1.7;padding:.7mm 0}
.toc a.l2{font:700 12.5pt/1.7 Naskh,serif;color:var(--rubric);margin-top:3mm}
.toc a.l3{display:none}
.part{margin-top:5mm}.toc + .part{break-before:page;margin-top:0}
h2{font:700 17pt/1.5 Naskh,serif;color:var(--rubric);margin:0 0 3mm;padding-bottom:1.5mm;border-bottom:.5mm solid var(--gold)}
h3{font:700 13pt/1.6 Naskh,serif;color:var(--ink);margin:0 0 2mm;padding-inline-start:3mm;border-inline-start:1.2mm solid var(--rubric);break-after:avoid}
.card{background:var(--card);border:.3mm solid var(--rule);border-radius:1.5mm;padding:2.5mm 3.5mm;margin:0 0 3.5mm;break-inside:avoid}
p{margin:0 0 2mm;orphans:3;widows:3}
strong{font-weight:700}
code{font:500 10pt/1.5 ui-monospace,Consolas,monospace;background:#e9dcb8;padding:0 1.2mm;border-radius:1mm;unicode-bidi:isolate;overflow-wrap:anywhere}
ul,ol{margin:0 0 3mm;padding:0 5mm 0 0}
li{margin:0 0 1mm;break-inside:avoid}
ol.steps{list-style:none;padding:0;counter-reset:s}
ol.steps li{position:relative;padding-inline-start:8mm;min-height:6mm}
ol.steps li::before{content:attr(data-n);position:absolute;inset-inline-start:0;top:1.2mm;width:6.4mm;height:6.4mm;border-radius:50%;background:var(--rubric);color:#fff7e8;font:700 10.5pt/6.4mm Naskh,serif;text-align:center}
ul.check{list-style:none;padding:0}
ul.check li{padding-inline-start:8mm;position:relative}
ul.check li::before{content:"";position:absolute;inset-inline-start:0;top:2mm;width:4.4mm;height:4.4mm;border:.4mm solid var(--ink2);border-radius:1mm}
pre{direction:ltr;text-align:left;unicode-bidi:isolate;background:#2b2118;color:#f3e8cc;font:500 8.6pt/1.55 ui-monospace,Consolas,"DejaVu Sans Mono",monospace;padding:2.6mm 3.2mm;margin:0 0 3mm;border-radius:1.4mm;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid}
${EN ? "h1,h2,h3,.toc-h,.toc a.l2,.cover h1{font-family:Latin,Naskh,serif!important}" : ""}
${EN ? "ol.steps li::before{font-family:Latin,Naskh,serif}" : ""}
${A4 ? `.cover{min-height:0;display:block;text-align:start;break-after:auto;margin-bottom:6mm}.cover .seal{display:none}.cover h1{font-size:23pt}.toc{break-after:auto}.toc + .part{break-before:auto;margin-top:6mm}.card{background:none;border:0;border-bottom:.3mm solid var(--rule);border-radius:0;padding:2mm 0 3mm;break-inside:auto}.part{margin-top:7mm}h2{break-after:avoid}h2.pb{break-before:page}` : ""}
`;
const doc = `<!doctype html><html lang="${EN ? "en" : "ar"}" dir="${EN ? "ltr" : "rtl"}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${html}</body></html>`;
fs.writeFileSync(OUT.replace(/\.pdf$/, ".html"), doc);

const b = await chromium.launch();
const p = await b.newPage();
await p.goto(pathToFileURL(OUT.replace(/\.pdf$/, ".html")).href, { waitUntil: "load" });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: OUT, ...(A4 ? { format: "A4" } : { width: "100mm", height: "178mm" }), printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>",
  footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;color:#7a6a58"><span class="pageNumber"></span></div>', margin: A4 ? { top: "16mm", bottom: "18mm", left: "16mm", right: "16mm" } : { top: "9mm", bottom: "11mm", left: "7mm", right: "7mm" } });
await b.close();
console.log("wrote", path.relative(process.cwd(), OUT), "(" + Math.round(fs.statSync(OUT).size / 1024) + " KB)");
