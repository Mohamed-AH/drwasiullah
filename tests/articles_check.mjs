/* Articles and fatwas (site side): body markers, hostile input, the article page, the list page, the home card, the footer link. No browser. */
import fs from "node:fs";
import { init, state, cleanArticles, parseBody, cleanHome } from "../site/js/core.js";
import { resolve, footer } from "../site/js/views.js";
let bad = 0;
const check = (n, c, x = "") => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : "  " + String(x).slice(0, 300)}`); };
const rd = f => JSON.parse(fs.readFileSync(f, "utf8"));
const cat = rd("site/catalogue.json"), lib = rd("site/data/library.json");

const body = `فقرة أولى
فقرة ثانية
## عنوان فرعي
> «نص الحديث السطر الأول»
> السطر الثاني
[رواه الدارمي (210)]
فقرة ثالثة <b>x</b>`;
const bl = parseBody(body);
check("parseBody: paragraphs, heading, one quote of two lines, its source line, last paragraph", JSON.stringify(bl.map(b => b.t)) === '["p","p","h","quote","src","p"]' && bl[3].lines.length === 2 && bl[4].text === "رواه الدارمي (210)", JSON.stringify(bl));
check("parseBody: blank lines ignored, a paragraph after a quote starts a new block, empty input", parseBody("\n\n  \n").length === 0 && parseBody("> a\nb\n> c").map(b => b.t).join() === "quote,p,quote");

const good = { id: "fatwa-test", title: "فتوى للاختبار", kind: "fatwa", q: "ما حكم كذا؟", body, source: "وردت من فريق الشيخ", hd: "1448-6-12" };
init(cat, lib, null, null, null, null, { articles: [good, { id: "Bad Id", title: "x", body: "y" }, { id: "no-body", title: "x", body: "" }, { id: "fatwa-test", title: "dup", body: "d" }, null, "str", { id: "evil-one", title: "<img src=x onerror=alert(1)>", kind: "weird", body: "> <script>alert(1)</script>\n[<b>src</b>]", hd: "9999-99-99", q: "‮bidi\u0000" }] });
check("cleanArticles: bad ids, empty bodies, duplicates and garbage dropped; unknown kind -> fatwa; bad date dropped; controls and bidi stripped", state.articles.map(a => a.id).join() === "fatwa-test,evil-one" && state.articles[1].kind === "fatwa" && !("hd" in state.articles[1]) && state.articles[1].q === "bidi", JSON.stringify(state.articles[1]));
for (const bad of [null, undefined, 5, "x", [], {}, { articles: "no" }]) if (cleanArticles(bad).length) check("garbage document -> no articles", false, JSON.stringify(bad));
check("title and question are capped", cleanArticles({ articles: [{ id: "cap-x", title: "ا".repeat(900), body: "b", q: "ب".repeat(5000) }] })[0].title.length === 200 && cleanArticles({ articles: [{ id: "cap-x", title: "t", body: "b", q: "ب".repeat(5000) }] })[0].q.length === 1500);

const pg = resolve("/article/fatwa-test/");
check("article page resolves with the title, the question frame, quote block and source line", pg.status === 200 && pg.html.includes('<h1 class="page-h">فتوى للاختبار</h1>') && pg.html.includes('class="art-q"') && pg.html.includes('<blockquote class="art-quote">') && pg.html.includes('class="art-srcline"') && pg.html.includes("<h3>عنوان فرعي</h3>"), pg.html.slice(0, 200));
check("article page: question and answer headings, Hijri date, source note, copy/print buttons", pg.html.includes(">السؤال<") && pg.html.includes(">الجواب<") && /١٢|12/.test(pg.html) && pg.html.includes("جمادى") && pg.html.includes("وردت من فريق الشيخ") && pg.html.includes("data-copy") && pg.html.includes("data-print"));
check("article page: text is escaped (no live tags)", pg.html.includes("&lt;b&gt;x&lt;/b&gt;") && !pg.html.includes("<b>x</b>"));
const ev = resolve("/article/evil-one/");
check("hostile article: no live script or image from the data", !/<script>alert|<img src=x/.test(ev.html) && ev.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), ev.html.slice(0, 200));
check("structured data: Article with headline; canonical path; indexable", JSON.stringify(pg.jsonld).includes('"@type":"Article"') && pg.path === "/article/fatwa-test/" && !pg.noindex);
check("unknown article id -> 404", resolve("/article/nope/").status === 404 && resolve("/article/fatwa-test/extra/").status === 404);
const lp = resolve("/articles/");
check("list page lists both articles; footer links to it on every page", lp.status === 200 && lp.html.includes("/article/fatwa-test/") && lp.html.includes("/article/evil-one/") && footer("/").includes('href="/articles/"'));
check("home: article card is OFF by default", state.home.blocks.find(b => b.id === "article").on === false && !resolve("/").html.includes("feat-art"));
init(cat, lib, null, null, null, { blocks: [{ id: "article", on: true, article: "fatwa-test" }] }, { articles: [good] });
const h = resolve("/").html;
check("home: article card shows title, the question as excerpt, Hijri date, read button, link to the list", h.includes("feat-art") && h.includes("فتوى للاختبار") && h.includes("ما حكم كذا؟") && h.includes('href="/article/fatwa-test/"') && h.includes("اقرأ الفتوى") && h.includes('href="/articles/"'), h.slice(h.indexOf("feat-art") - 20, h.indexOf("feat-art") + 400));
check("home: unknown or hostile article id renders nothing", (init(cat, lib, null, null, null, { blocks: [{ id: "article", on: true, article: "nope" }] }, { articles: [good] }), !resolve("/").html.includes("feat-art")) && cleanHome({ blocks: [{ id: "article", on: true, article: { a: 1 } }] }).blocks[0].article === "");
init(cat, lib, null, null, null, null, null);
check("no articles: no list page, no footer link, nothing else changes", resolve("/articles/").status === 404 && !footer("/").includes("/articles/"));

/* sharing, search wording, related series, structured data */
init(cat, lib, null, null, null, null, { articles: [{ ...good, id: "share-one", desc: "وصف قصير للبحث", phrases: ["حكم كذا", "رأي الشيخ في كذا", "ثالثة", "رابعة", "خامسة"], related: [cat.series[0].id, "nope", cat.series[0].id], date: "2026-12-08" }, { ...good, id: "share-bad", date: "2026-13-45", related: "x", phrases: "y", desc: "‮x\n y" }] });
const sh = resolve("/article/share-one/"), sb = resolve("/article/share-bad/");
check("cleanArticles: description, at most 4 phrases, related de-duplicated and real, valid date kept; bad date/related/phrases dropped", state.articles[0].desc === "وصف قصير للبحث" && state.articles[0].phrases.length === 4 && state.articles[0].related.length === 1 && state.articles[0].date === "2026-12-08" && !("date" in state.articles[1]) && !("related" in state.articles[1]) && !("phrases" in state.articles[1]) && state.articles[1].desc === "x y", JSON.stringify(state.articles.map(a => [a.desc, a.phrases, a.related, a.date])));
check("share buttons: native share (hidden until the browser supports it) + WhatsApp, Telegram, X, Facebook as icon-only plain https links with an Arabic accessible name and the page URL; no script tags", sh.html.includes("data-share hidden") && ["sh-whatsapp", "sh-telegram", "sh-x", "sh-facebook"].every(c => sh.html.includes(c)) && ["شارك عبر واتساب", "شارك عبر تيليجرام", "شارك عبر إكس", "شارك عبر فيسبوك"].every(l => sh.html.includes(l)) && (sh.html.match(/class="ic brand"/g) || []).length === 4 && !/>\s*(WhatsApp|Telegram|Facebook)\s*</.test(sh.html) && ["https://wa.me/?text=", "https://t.me/share/url?url=", "https://twitter.com/intent/tweet?text=", "https://www.facebook.com/sharer/sharer.php?u="].every(u => sh.html.includes(u)) && sh.html.includes(encodeURIComponent("https://drwasiullah.com/article/share-one/")) && sh.html.includes('rel="noopener noreferrer"') && !/<script/.test(sh.html), sh.html.slice(sh.html.indexOf("art-tools"), sh.html.indexOf("art-tools") + 400));
check("search phrases are NOT printed on the page (they are only in the structured data); «related lessons» block with the series link", !sh.html.includes("رأي الشيخ في كذا") && !sh.html.includes("art-also") && sh.html.includes('class="art-more"') && sh.html.includes("دروس ذات صلة") && sh.html.includes(`href="/series/${cat.series[0].id}/"`) && !sb.html.includes("art-more") && JSON.stringify(sh.jsonld).includes("رأي الشيخ في كذا") && !JSON.stringify(sh.jsonld).includes("خامسة"));
const ld = sh.jsonld.find(x => x["@type"] === "Article");
check("structured data: dates, image, keywords, author, mainEntityOfPage, free to read", ld && ld.datePublished === "2026-12-08" && ld.image.endsWith("/og/article/share-one.png") && ld.keywords.includes("حكم كذا") && ld.author.name && ld.mainEntityOfPage === "https://drwasiullah.com/article/share-one/" && ld.isAccessibleForFree === true && !("datePublished" in resolve("/article/share-bad/").jsonld.find(x => x["@type"] === "Article")));
check("page head: share picture of its own, description from the portal field", sh.image === "https://drwasiullah.com/og/article/share-one.png" && sh.description === "وصف قصير للبحث" && sb.description !== "وصف قصير للبحث", sh.description);
console.log(bad ? `${bad} FAILED` : "all article checks passed");
process.exit(bad ? 1 : 0);
