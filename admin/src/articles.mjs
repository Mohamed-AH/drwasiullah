/* «الفتاوى والمقالات»: fatwas and articles in the Sheikh's name, as received from his team. Stored as ONE D1 `docs` row `articles` ({ articles: [...] }, drafts included);
   Publish exports the published ones to site/data/articles.json (scripts/db.mjs strips `status`). Same pattern as the home layout: optimistic `ver` of the whole row,
   one audited batch per write, no HTML anywhere (the body is plain text with three markers, parsed on the site by parseBody() in core.js). */
import { auditStmt } from "./audit.mjs";
import { verOf } from "./content.mjs";
import { hijriToGregorian } from "./hijri.mjs";
import { esc, layout } from "./html.mjs";

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const text = (s, n) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f‎‏‪-‮⁦-⁩]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const KINDS = { fatwa: "فتوى", article: "مقال" }, STATUSES = { draft: "مسودة", published: "منشور", hidden: "مخفي" };
export const LIMITS = { title: 200, q: 1500, body: 20000, source: 400, desc: 200, phrase: 80, enTitle: 250, enQ: 2000, enBody: 25000, enSource: 500, enDesc: 250 };

export async function loadArticles(db) {
  const r = await db.prepare("SELECT data FROM docs WHERE name = 'articles'").first();
  let list = []; try { list = r ? JSON.parse(r.data).articles : []; } catch { /* corrupt: start empty */ }
  return { list: Array.isArray(list) ? list : [], ver: await verOf(r ? r.data : "") };
}
const put = (db, list) => db.prepare("INSERT OR REPLACE INTO docs (name, data) VALUES ('articles', ?)").bind(JSON.stringify({ articles: list }));

export async function saveArticle(f, env, user, redirect) {
  const db = env.DB, { list, ver } = await loadArticles(db), old = String(f.get("old") ?? "");
  const back = (code, kind, id) => redirect(id ? `/articles/${encodeURIComponent(id)}` : "/articles/new", code, kind);
  if (String(f.get("ver") ?? "") !== ver) return back("conflict", "err", old);
  const id = old || clean(f.get("id"), 60).toLowerCase(), title = clean(f.get("title"), LIMITS.title), body = text(f.get("body"), LIMITS.body);
  const kind = f.get("kind") === "article" ? "article" : "fatwa", status = String(f.get("status") ?? "draft"), q = text(f.get("q"), LIMITS.q), source = clean(f.get("source"), LIMITS.source);
  if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(id) || !title || !body || !(status in STATUSES)) return back("invalid", "err", old);
  const hdRaw = String(f.get("hd") ?? "").trim();
  let hd = "";
  if (hdRaw) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(hdRaw);
    if (!m || +m[1] < 1300 || +m[1] > 1600 || !hijriToGregorian(+m[1], +m[2], +m[3])) return back("bad_date", "err", old);
    hd = `${+m[1]}-${+m[2]}-${+m[3]}`;
  }
  const desc = clean(f.get("desc"), LIMITS.desc), phrases = String(f.get("phrases") ?? "").split("\n").map(x => clean(x, LIMITS.phrase)).filter(Boolean).slice(0, 4);
  const known = new Set((await db.prepare("SELECT id FROM series").all()).results.map(r => r.id)), related = [...new Set(f.getAll("related").map(String).filter(i => known.has(i)))].slice(0, 4);
  const date = hd ? hijriToGregorian(+hd.split("-")[0], +hd.split("-")[1], +hd.split("-")[2]) : "";           // Gregorian only for search engines (structured data); readers see Hijri
  /* English translation (text from the Sheikh's team): optional; it goes live only when its status is «published» AND the team's approval box is ticked */
  const en = { title: clean(f.get("en_title"), LIMITS.enTitle), q: text(f.get("en_q"), LIMITS.enQ), body: text(f.get("en_body"), LIMITS.enBody), source: clean(f.get("en_source"), LIMITS.enSource), desc: clean(f.get("en_desc"), LIMITS.enDesc) };
  const enStatus = String(f.get("en_status") ?? "draft"), enReviewed = f.get("en_reviewed") === "1", hasEn = !!(en.title || en.q || en.body || en.source || en.desc);
  if (hasEn && (!en.title || !en.body)) return back("en_incomplete", "err", old);
  if (hasEn && (!(enStatus in STATUSES))) return back("invalid", "err", old);
  if (hasEn && enStatus === "published" && !enReviewed) return back("en_need_review", "err", old);
  const translations = hasEn ? { en: { title: en.title, ...(en.q ? { q: en.q } : {}), body: en.body, ...(en.source ? { source: en.source } : {}), ...(en.desc ? { desc: en.desc } : {}), status: enStatus, reviewed: enReviewed } } : null;
  const at = list.findIndex(a => a.id === id);
  if (!old && at >= 0) return back("id_used", "err", "");
  if (old && at < 0) return redirect("/articles", "unknown_lesson", "err");
  const next = { id, title, kind, ...(q ? { q } : {}), body, ...(source ? { source } : {}), ...(hd ? { hd } : {}), ...(date ? { date } : {}), ...(desc ? { desc } : {}), ...(phrases.length ? { phrases } : {}), ...(related.length ? { related } : {}), ...(translations ? { translations } : {}), status };
  if (at >= 0 && JSON.stringify(list[at]) === JSON.stringify(next)) return back("nochange", "ok", id);
  const out = at >= 0 ? list.map((a, i) => i === at ? next : a) : [...list, next];
  await db.batch([put(db, out), auditStmt(db, user.email, at >= 0 ? "article.edit" : "article.add", "article", id, at >= 0 ? { title: list[at].title, status: list[at].status } : null, { title, kind, status, en: translations ? translations.en.status + (translations.en.reviewed ? "+reviewed" : "") : null })]);
  return back("saved", "ok", id);
}

export async function articlesListPage(db, user, flash) {
  const { list } = await loadArticles(db);
  const rows = list.map(a => `<tr><td><a href="/articles/${encodeURIComponent(a.id)}">${esc(a.title)}</a></td><td>${KINDS[a.kind] || ""}</td><td>${STATUSES[a.status] || ""}</td><td>${a.translations && a.translations.en ? `EN · ${STATUSES[a.translations.en.status] || ""}${a.translations.en.reviewed ? " ✓" : ""}` : "—"}</td><td class="ltr">${esc(a.id)}</td></tr>`).join("");
  const body = `<p class="muted">الفتاوى والمقالات المنسوبة إلى الشيخ كما وردت من فريقه. تظهر في الموقع بعد «النشر»؛ ولاختيار مادة مميزة للصفحة الرئيسية استخدم «الصفحة الرئيسية».</p>
<p><a class="btn" href="/articles/new">+ مادة جديدة</a></p>
${list.length ? `<div class="scroll" tabindex="0" role="region" aria-label="المواد"><table><thead><tr><th>العنوان</th><th>النوع</th><th>الحالة</th><th>English</th><th>المعرّف</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">لا توجد مواد بعد.</p>`}`;
  return layout({ title: "الفتاوى والمقالات", user, path: "/articles", body, flash });
}

export async function articleEditPage(db, user, id, flash) {            // id === null: a new one
  const { list, ver } = await loadArticles(db);
  const allSeries = (await db.prepare("SELECT id, title FROM series WHERE status = 'published' ORDER BY sec, origin, pos").all()).results;
  let a = { title: "", kind: "fatwa", q: "", body: "", source: "", hd: "", status: "draft" };
  let en = {};
  if (id) { a = list.find(x => x.id === id); if (!a) return null; en = (a.translations && a.translations.en) || {}; }
  const opts = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}"${k === sel ? " selected" : ""}>${v}</option>`).join("");
  const body = `<p class="muted"><a href="/articles">رجوع إلى القائمة</a></p>
<form method="post" action="/articles/save"><input type="hidden" name="ver" value="${ver}"><input type="hidden" name="old" value="${esc(id || "")}">
${id ? `<p>المعرّف: <span class="ltr">${esc(id)}</span></p>` : `<p><label>المعرّف (إنجليزي، لا يتغيّر لاحقًا) <input name="id" class="ltr" required maxlength="60" size="30" pattern="[a-z0-9][a-z0-9\\-]{1,59}" placeholder="fatwa-rijal-al-fajr"></label></p>`}
<p><label>العنوان<br><input name="title" class="wide" required maxlength="${LIMITS.title}" value="${esc(a.title)}"></label></p>
<p><label>النوع <select name="kind">${opts(KINDS, a.kind)}</select></label> <label>التاريخ الهجري (اختياري) <input name="hd" class="ltr" size="10" maxlength="10" placeholder="1448-6-12" value="${esc(a.hd ?? "")}"></label> <label>الحالة <select name="status">${opts(STATUSES, a.status)}</select></label></p>
<p><label>السؤال (اختياري؛ يظهر في إطار)<br><textarea name="q" rows="4" maxlength="${LIMITS.q}" class="wide">${esc(a.q ?? "")}</textarea></label></p>
<p><label>النص / الجواب<br><textarea name="body" rows="18" required maxlength="${LIMITS.body}" class="wide">${esc(a.body)}</textarea></label></p>
<p class="muted">التنسيق: كل سطر فقرة. السطر الذي يبدأ بـ <span class="ltr">&gt;</span> اقتباس (آية أو حديث أو أثر)، وتُضمّ الأسطر المتتالية في اقتباس واحد. السطر الذي بين قوسين مربعين <span class="ltr">[ ]</span> هو مصدر الاقتباس الذي قبله. والسطر الذي يبدأ بـ <span class="ltr">##</span> عنوان فرعي. لا شيء غير ذلك.</p>
<details${a.desc || (a.phrases || []).length || (a.related || []).length ? " open" : ""}><summary>للبحث والمشاركة (اختياري)</summary>
<p><label>وصف قصير لمحركات البحث وللمشاركة (حتى ${LIMITS.desc} حرفًا؛ إن تُرك فارغًا يؤخذ مطلع السؤال)<br><textarea name="desc" rows="2" maxlength="${LIMITS.desc}" class="wide">${esc(a.desc ?? "")}</textarea></label></p>
<p><label>عبارات يبحث بها الناس عن المسألة (عبارة في كل سطر، حتى ٤؛ تُحفظ في بيانات الصفحة لمحركات البحث ولا تظهر في النص)<br><textarea name="phrases" rows="4" maxlength="400" class="wide">${esc((a.phrases || []).join("\n"))}</textarea></label></p>
<p>دروس ذات صلة (سلاسل يشاهدها القارئ أو يستمع إليها، حتى ٤):</p><div class="checks">${allSeries.map(o => `<label><input type="checkbox" name="related" value="${esc(o.id)}"${(a.related || []).includes(o.id) ? " checked" : ""}> ${esc(o.title)}</label>`).join("")}</div></details>
<details${a.translations && a.translations.en ? " open" : ""}><summary>الترجمة الإنجليزية (يكتبها فريق الشيخ)</summary>
<p class="muted">الصق هنا النص الإنجليزي كما وصل من الفريق دون تعديل. التنسيق نفسه (سطر = فقرة، <span class="ltr">&gt;</span> اقتباس، <span class="ltr">[ ]</span> مصدر). لا تظهر الترجمة في الموقع إلا إذا كانت الحالة «منشور» <strong>وعلّمتَ مربع اعتماد الفريق</strong> ثم ضغطتَ «النشر».</p>
<p><label>Title<br><input name="en_title" dir="ltr" class="wide" maxlength="${LIMITS.enTitle}" value="${esc(en.title ?? "")}"></label></p>
<p><label>Question (optional)<br><textarea name="en_q" dir="ltr" rows="3" maxlength="${LIMITS.enQ}" class="wide">${esc(en.q ?? "")}</textarea></label></p>
<p><label>Answer / text<br><textarea name="en_body" dir="ltr" rows="16" maxlength="${LIMITS.enBody}" class="wide">${esc(en.body ?? "")}</textarea></label></p>
<p><label>Source note (optional)<br><input name="en_source" dir="ltr" class="wide" maxlength="${LIMITS.enSource}" value="${esc(en.source ?? "")}"></label></p>
<p><label>Short description for search results (optional, ≤ ${LIMITS.enDesc})<br><textarea name="en_desc" dir="ltr" rows="2" maxlength="${LIMITS.enDesc}" class="wide">${esc(en.desc ?? "")}</textarea></label></p>
<p><label>الحالة <select name="en_status">${opts(STATUSES, en.status ?? "draft")}</select></label> <label><input type="checkbox" name="en_reviewed" value="1"${en.reviewed ? " checked" : ""}> اعتمد فريق الشيخ هذه الترجمة للنشر</label></p></details>
<p><label>المصدر / ملاحظة (اختياري، يظهر أسفل المادة)<br><input name="source" class="wide" maxlength="${LIMITS.source}" value="${esc(a.source ?? "")}"></label></p>
<p><button>حفظ</button> <a href="/articles">إلغاء</a></p></form>`;
  return layout({ title: id ? "تعديل مادة" : "مادة جديدة", user, path: "/articles", body, flash });
}
