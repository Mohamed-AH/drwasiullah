/* «الفتاوى والمقالات» in the admin portal (HTTP). Run through tests/admin_run_all.sh, which then exports the database and builds the site (chain check). */
const BASE = process.env.BASE || "http://localhost:8791";
let bad = 0;
const check = (name, cond, extra = "") => { if (!cond) bad++; console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : "  " + String(extra).slice(0, 300)}`); };
const A = "boss@example.com", E = "ed@example.com", H = { "sec-fetch-site": "same-origin" };
const get = (path, email = A) => fetch(BASE + path, { redirect: "manual", headers: { "x-dev-email": email } });
const html = async (path, email = A) => (await get(path, email)).text();
const post = (path, pairs, email = A, hdr = H) => { const p = new URLSearchParams(); for (const [k, v] of pairs) p.append(k, v); return fetch(BASE + path, { method: "POST", redirect: "manual", body: p, headers: { "x-dev-email": email, ...hdr } }); };
const loc = r => r.headers.get("location") || "";
const ver = h => /name="ver" value="([0-9a-f]+)"/.exec(h)[1];

const BODY = "فقرة أولى من الجواب\n> «قال أبو موسى: إني رأيت في المسجد أمرًا أنكرته»\n> فقال: «فعدوا سيئاتكم»\n[رواه الدارمي: (210)]\nفقرة ختامية <b>x</b>";
check("menu entry and pages for editors and admins", (await html("/", E)).includes('href="/articles"') && (await get("/articles", E)).status === 200 && (await get("/articles/new")).status === 200);
check("cross-site post refused; unknown id is 404", (await post("/articles/save", [["id", "x"]], A, { "sec-fetch-site": "cross-site" })).status === 403 && (await get("/articles/no-such")).status === 404);
let pg = await html("/articles/new");
const form = (o = {}) => [["ver", o.ver || ver(pg)], ["old", o.old ?? ""], ["id", o.id ?? "fatwa-test-one"], ["title", o.title ?? "فتوى فضيلة الشيخ المحدث وصي الله عباس حفظه الله في (اختبار)"], ["kind", o.kind ?? "fatwa"], ["status", o.status ?? "published"], ["hd", o.hd ?? ""], ["q", o.q ?? "ما رأيكم في كذا؟"], ["body", o.body ?? BODY], ["source", o.source ?? "وردت من فريق الشيخ"], ["desc", o.desc ?? "وصف للبحث والمشاركة"], ["phrases", o.phrases ?? "حكم كذا\n\nرأي الشيخ في كذا"], ...(o.related ?? ["tadrib", "no-such-series"]).map(r => ["related", r]), ...(o.en ? [["en_title", o.en.title ?? ""], ["en_q", o.en.q ?? ""], ["en_body", o.en.body ?? ""], ["en_source", o.en.source ?? ""], ["en_desc", o.en.desc ?? ""], ["en_status", o.en.status ?? "draft"], ...(o.en.reviewed ? [["en_reviewed", "1"]] : [])] : [])];
check("page explains the three body markers", pg.includes("اقتباس") && pg.includes("مصدر"));
check("missing title / bad id / bad status refused", loc(await post("/articles/save", form({ title: "" }))).includes("err=invalid") && loc(await post("/articles/save", form({ id: "Bad Id" }))).includes("err=invalid") && loc(await post("/articles/save", form({ status: "weird" }))).includes("err=invalid"));
check("an impossible Hijri date is refused", loc(await post("/articles/save", form({ hd: "1448-6-31" }))).includes("err=bad_date"));
check("stale version token refused", loc(await post("/articles/save", form({ ver: "0".repeat(16) }))).includes("err=conflict"));
const ok = await post("/articles/save", form({ hd: "1448-6-12" }));
check("add: saved and redirected to the edit page", loc(ok).includes("/articles/fatwa-test-one") && loc(ok).includes("ok=saved"), loc(ok));
let ed = await html("/articles/fatwa-test-one");
check("edit form shows what was saved (escaped), the date and the status", ed.includes("ما رأيكم في كذا؟") && ed.includes("&lt;b&gt;x&lt;/b&gt;") && !ed.includes("<b>x</b>") && ed.includes('value="1448-6-12"') && /<option value="published" selected>/.test(ed));
pg = await html("/articles/new");
check("the same id cannot be added twice", loc(await post("/articles/save", form({}))).includes("err=id_used"));
check("saving unchanged says so", loc(await post("/articles/save", form({ old: "fatwa-test-one", ver: ver(ed), hd: "1448-6-12" }))).includes("nochange"));
check("a draft and an article-kind item can be added", loc(await post("/articles/save", form({ id: "draft-one", title: "مسودة", kind: "article", status: "draft", q: "", source: "" }))).includes("ok=saved"));
ed = await html("/articles/fatwa-test-one");
check("edit: title changed, flash ok, audit has article.add and article.edit", loc(await post("/articles/save", form({ old: "fatwa-test-one", ver: ver(ed), title: "عنوان معدّل", hd: "1448-6-12" }))).includes("ok=saved") && (await html("/audit")).includes("article.edit") && (await html("/audit")).includes("article.add"));
const list = await html("/articles");
check("list shows both with kind and status", list.includes("عنوان معدّل") && list.includes("مسودة") && list.includes("مقال") && list.includes("منشور"));

/* the home block: only a published article can be chosen */
let hp = await html("/home");
check("home layout lists the article block with a chooser of published articles only", /name="farticle"/.test(hp) && hp.includes("عنوان معدّل") && !/<option value="draft-one"/.test(hp));
const ids = [...hp.matchAll(/<input type="hidden" name="ids" value="([a-z]+)">/g)].map(m => m[1]);
/* search / share fields */
ed = await html("/articles/fatwa-test-one");
check("edit form keeps description, phrases (one per line, empty lines dropped) and the ticked related series (unknown ids dropped)", ed.includes("وصف للبحث والمشاركة") && /حكم كذا\nرأي الشيخ في كذا/.test(ed) && /name="related" value="tadrib"[^>]*checked/.test(ed) && !ed.includes("no-such-series"), ed.slice(ed.indexOf("للبحث"), ed.indexOf("للبحث") + 500));
check("a related series from the list is offered", /name="related" value="muslim"/.test(ed) || /name="related" value="tadrib"/.test(ed));
/* English translation (text from the team): draft is fine; publishing needs the team's approval box; title and text come together */
const EN = { title: "Fatwa of the Shaykh on (the “Men of Fajr” Campaign)", q: "What is your opinion?", body: "First paragraph ﷺ\n> “A hadith line”\n[Narrated by al-Darimi (210)]\nLast line <b>x</b>", source: "Sent by the team", desc: "A short English description" };
const ed0 = await html("/articles/fatwa-test-one"), v0 = ver(ed0), base = o => form({ old: "fatwa-test-one", ver: v0, hd: "1448-6-12", title: "عنوان معدّل", ...o });
check("English only half filled (no text) is refused", loc(await post("/articles/save", base({ en: { title: "only a title" } }))).includes("err=en_incomplete"));
check("English published without the team's approval box is refused", loc(await post("/articles/save", base({ en: { ...EN, status: "published" } }))).includes("err=en_need_review"));
check("English saved as a draft (not approved) is accepted", loc(await post("/articles/save", base({ en: { ...EN, status: "draft" } }))).includes("ok=saved"));
let ed1 = await html("/articles/fatwa-test-one");
check("edit form shows the English fields (escaped), draft status, approval box unchecked; list shows EN · draft", ed1.includes('value="Fatwa of the Shaykh on (the “Men of Fajr” Campaign)"') && ed1.includes("Last line &lt;b&gt;x&lt;/b&gt;") && !ed1.includes("Last line <b>x</b>") && ed1.indexOf('<option value="draft" selected>', ed1.indexOf('name="en_desc"')) > 0 && /name="en_reviewed" value="1">/.test(ed1) && (await html("/articles")).includes("EN ·"), ed1.slice(ed1.indexOf("en_title"), ed1.indexOf("en_title") + 200));
check("English published AND approved is accepted; the list shows the tick", loc(await post("/articles/save", base({ ver: ver(ed1), en: { ...EN, status: "published", reviewed: true } }))).includes("ok=saved") && (await html("/articles")).includes("✓"));
check("clearing every English field removes the translation", loc(await post("/articles/save", base({ ver: ver(await html("/articles/fatwa-test-one")), en: {} }))).includes("ok=saved") && !(await html("/articles/fatwa-test-one")).includes("Fatwa of the Shaykh"));
check("the English translation is back for the chain check at the end", loc(await post("/articles/save", base({ ver: ver(await html("/articles/fatwa-test-one")), en: { ...EN, status: "published", reviewed: true } }))).includes("ok=saved"));
const hform = (article) => { const p = [["ver", ver(hp)], ["move", ""]]; for (const id of ids) { p.push(["ids", id]); if (id === "article") { p.push(["on_article", "1"], ["farticle", article]); continue; } if (id !== "featured") p.push(["on_" + id, "1"]); if (id === "shelf") p.push(["count_shelf", "10"]); if (id === "latest") p.push(["count_latest", "8"]); } return p; };
check("choosing a draft or unknown article stores nothing", loc(await post("/home/save", hform("draft-one"))).includes("ok=home_saved") && /name="farticle"/.test(await html("/home")) && !/<option value="draft-one" selected/.test(await html("/home")));
hp = await html("/home");
check("choosing the published article saves it", loc(await post("/home/save", hform("fatwa-test-one"))).includes("ok=home_saved") && /<option value="fatwa-test-one" selected>/.test(await html("/home")));
console.log(bad ? `${bad} FAILED` : "all article portal checks passed");
process.exit(bad ? 1 : 0);
