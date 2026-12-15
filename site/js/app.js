/* Browser app. Pages arrive pre-rendered (scripts/build.mjs); this script wires them up and handles client-side navigation. */
import { init, state, byId, seriesById, secById, ic, safeYt, cleanQuery, oneOf, hashToPath, PAGE, SECTIONS, fmtNum, t, href, setLang, registerDict, registerGlossary, setBio, splitLang, isLtr, LANGS, LANG_META } from "./core.js";
import { resolve, searchResults, seriesInfo, seriesList, langLinks, switcherOn, contactForm, CONTACT_EMAIL } from "./views.js";
import { loadLive, renderBanners, fillNews, applyNotices } from "./live.js";

/* language of this page: the build writes <html lang dir> (and data-langs / data-indexed once more than Arabic is live); other languages bring their own dictionary */
const PAGE_LANG = document.documentElement.lang || "ar", dset = document.documentElement.dataset;
if (dset.langs) LANGS.enabled = dset.langs.split(","); else LANGS.enabled = ["ar", PAGE_LANG].filter((x, i, a) => a.indexOf(x) === i);
if (dset.indexed) LANGS.indexed = dset.indexed.split(",");
setLang(PAGE_LANG);
const langReady = PAGE_LANG === "ar" ? Promise.resolve() : import(`/i18n/${PAGE_LANG}.js`).then(m => { registerDict(PAGE_LANG, m.default); if (m.glossary) registerGlossary(PAGE_LANG, m.glossary); }).catch(() => {});   // on failure the Arabic text is the fallback

/* live layer (banners, announcements, schedule notices): fetched once per page load, shown wherever the current page has a place for it */
const liveData = loadLive();

const $ = s => document.querySelector(s);
const app = $("#app"), live = $("#sr-live");
const debounce = (f, ms = 160) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const SECIDS = SECTIONS.map(s => s.id);

/* ───────── Meta (kept in sync on client-side navigation) ───────── */
function applyMeta(p) {
  const url = location.origin + p.path;
  document.title = p.title;
  const set = (sel, attr, v) => { const e = $(sel); if (e) e.setAttribute(attr, v); };
  set("#m-desc", "content", p.description); set("#m-canon", "href", url); set("#m-robots", "content", p.noindex ? "noindex, follow" : "index, follow, max-image-preview:large");
  set("#og-title", "content", p.title); set("#og-desc", "content", p.description); set("#og-url", "content", url); set("#og-img", "content", p.image); set("#og-type", "content", p.ogType);
  set("#tw-title", "content", p.title); set("#tw-desc", "content", p.description); set("#tw-img", "content", p.image);
  const ld = $("#ld"); if (ld) ld.textContent = JSON.stringify(p.jsonld).replace(/</g, "\\u003c");
}
function markNav(nav) {
  document.querySelectorAll("[data-nav]").forEach(a => {
    const on = a.dataset.nav === nav;
    a.classList.toggle("on", on && !a.classList.contains("bn"));
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

/* ───────── Router ───────── */
let navigated = false;   // true after the first client-side navigation: enables autoplay for audio lessons the user clicked on
export function go(url) { history.pushState(null, "", url); route(false); }
function route(initial) {
  setDrawer(false);
  const u = new URL(location.href), p = resolve(u.pathname, u.searchParams);
  const hydrated = initial && app.dataset.route === p.path && p.status === 200;
  if (!hydrated) { app.innerHTML = p.html; app.dataset.route = p.path; applyMeta(p); }
  markNav(p.nav);
  if (p.status === 200) document.querySelectorAll(".langs a[data-lang]").forEach(a => { const l = langLinks(p.path).find(x => x.lang === a.dataset.lang); if (l) a.href = l.href + (p.path === href.search() ? u.search : ""); });   // the switcher follows the page
  wire(p, !initial);
  if (!initial) {
    const h1 = app.querySelector("h1");
    if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
    live.textContent = p.title;
    scrollTo(0, 0);
    navigated = true;
  }
}
addEventListener("popstate", () => route(false));
// «تحميل» on an audio lesson. Where the host allows it (CORS) the file is fetched and saved under a readable name without leaving the page; the host
// makkahscholars.org answers with "Content-Disposition: attachment", so a plain same-tab link already saves in place; anything else (or a fetch that
// fails, e.g. CORS not enabled yet) opens the file in a new tab like an ordinary link. Files over 150 MB always take the plain route.
const DL_MAX = 150 * 1024 * 1024, DL_FETCH = new Set(["media.drwasiullah.com", "archive.org"]), dlFailed = new Set();
/* Anonymous usage counters: one tiny POST per event (play = 30 s really listened, download = the button, watch = the video play button).
   Only the lesson id and the kind are sent: no cookie, no IP stored, nothing that identifies or follows a visitor, so there is nothing to opt out of
   (Do Not Track / Global Privacy Control are about identifying data; skipping them only made the numbers wrong: Brave sends GPC by default). */
const track = (id, e) => {
  try {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id || "")) return;
    navigator.sendBeacon("/api/event", new Blob([JSON.stringify({ id, e })], { type: "text/plain" }));
  } catch { /* counting must never break the page */ }
};
/* article counters (anonymous: article id, language of the page, kind of event): the same idea as track() above, answered by POST /api/aevent */
const trackArticle = (id, e, l = "ar") => { try { if (/^[a-z0-9][a-z0-9-]{1,59}$/.test(id || "")) navigator.sendBeacon("/api/aevent", new Blob([JSON.stringify({ a: id, l, e })], { type: "text/plain" })); } catch { /* counting must never break the page */ } };
let readTimer = 0;
const saveFile = (href, name) => { const d = document.createElement("a"); d.href = href; if (name) d.download = name; d.rel = "noopener"; document.body.appendChild(d); d.click(); d.remove(); };
const openTab = href => window.open(href, "_blank", "noopener");
document.addEventListener("click", async e => {
  const a = e.target.closest("a[data-dl]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  track(a.dataset.lid, "download");
  if (a.getAttribute("aria-busy")) return;
  const host = new URL(a.href).hostname;
  if (host === "makkahscholars.org") return saveFile(a.href);
  if (!DL_FETCH.has(host) || dlFailed.has(host)) return openTab(a.href);
  const label = [...a.childNodes].reverse().find(n => n.nodeType === 3), text = label ? label.textContent : "";
  const say = t => { if (label) label.textContent = t; };
  a.setAttribute("aria-busy", "true"); say(t("dl.busy"));
  const name = (a.dataset.dl || "audio").replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) + (/\.(mp3|m4a|ogg|wav)$/i.exec(new URL(a.href).pathname) || [".mp3"])[0];
  try {
    const r = await fetch(a.href, { credentials: "omit", referrerPolicy: "no-referrer" });
    const total = +r.headers.get("content-length") || 0;
    if (!r.ok || total > DL_MAX || !r.body) { r.body && r.body.cancel(); throw new Error("plain"); }
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      parts.push(value); got += value.length;
      if (total) say(t("dl.pct", { n: fmtNum(Math.min(99, Math.floor(got * 100 / total))) }));
    }
    const url = URL.createObjectURL(new Blob(parts, { type: r.headers.get("content-type") || "audio/mpeg" }));
    saveFile(url, name); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch { dlFailed.add(host); openTab(a.href); }
  finally { a.removeAttribute("aria-busy"); say(text); }
});

/* ───────── Contact form («تواصل معنا»): the same form on /contact/ and in a dialog opened from the footer / drawer (a browser without <dialog> just follows the link) ───────── */
function wireContactForm(root, done) {
  const f = root.querySelector("form.cform"); if (!f) return;
  const st = f.querySelector(".cf-st"), btn = f.querySelector("button[type=submit]"), t0 = Date.now(), fields = [...f.querySelectorAll("input[name=name],input[name=email],textarea")];
  const bad = x => !x.value.trim() || (x.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.value.trim())) || (x.name === "message" && x.value.trim().length < 10);
  fields.forEach(x => x.addEventListener("input", () => x.removeAttribute("aria-invalid")));
  f.addEventListener("submit", async e => {
    e.preventDefault();
    if (btn.disabled) return;
    const wrong = fields.filter(bad);
    fields.forEach(x => x.toggleAttribute("aria-invalid", wrong.includes(x)));
    if (wrong.length) { st.textContent = t("contact.invalid"); wrong[0].focus(); return; }
    btn.disabled = true; st.textContent = t("contact.sending");
    let msg = t("contact.fail", { email: CONTACT_EMAIL });
    try {
      const r = await fetch("/api/contact", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ name: f.name.value, email: f.email.value, message: f.message.value, website: f.website.value, ts: t0 }) });
      if (r.ok) {
        root.querySelector("form.cform").outerHTML = `<div class="cf-ok" role="status" tabindex="-1">${ic("check", 22)}<p>${t("contact.thanks")}</p></div>`;
        const ok = root.querySelector(".cf-ok"); ok.focus(); if (done) done(); return;
      }
      if (r.status === 429) msg = t("contact.rate"); else if (r.status === 400) msg = t("contact.invalid");
    } catch { /* offline: the message below */ }
    st.textContent = msg; btn.disabled = false;
  });
}
let cdlg = null;
function openContact(opener) {
  if (typeof HTMLDialogElement === "undefined") return false;
  if (!cdlg) {
    cdlg = document.createElement("dialog"); cdlg.className = "cdlg"; cdlg.setAttribute("aria-labelledby", "cdlg-h");
    cdlg.innerHTML = `<div class="cdlg-h"><h2 id="cdlg-h">${t("contact.title")}</h2><button type="button" class="icon-btn" aria-label="${t("contact.close")}">${ic("x", 22)}</button></div><div class="cform-box"></div>`;
    if (typeof cdlg.showModal !== "function") { cdlg = null; return false; }
    cdlg.querySelector("button").addEventListener("click", () => cdlg.close());
    cdlg.addEventListener("click", e => { if (e.target === cdlg) cdlg.close(); });                  // a click on the backdrop
    cdlg.addEventListener("close", () => { document.body.classList.remove("lock"); const o = cdlg._opener; (o && o.isConnected && o.offsetParent !== null ? o : burger).focus(); });
    document.body.appendChild(cdlg);
  }
  const box = cdlg.querySelector(".cform-box"); box.innerHTML = contactForm(); wireContactForm(box);
  cdlg._opener = opener; document.body.classList.add("lock"); cdlg.showModal();
  box.querySelector("input").focus();
  return true;
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.origin !== location.origin || a.pathname !== href.contact() || location.pathname === href.contact()) return;
  const wasDrawer = drawer.classList.contains("open");
  if (wasDrawer) setDrawer(false);
  if (openContact(wasDrawer ? burger : a)) e.preventDefault();
});

document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if ((a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin) return;
  if (a.getAttribute("href") === "#") return;
  if (!a.pathname.endsWith("/")) return;                      // files (.pdf, .json …) and the 404 page: normal navigation
  if (a.hasAttribute("hreflang") && a.hreflang !== document.documentElement.lang) return;   // a link to the other-language page of the same article (e.g. «Read in English»): a real page load
  if (a.dataset.lang) { try { localStorage.setItem("lang", a.dataset.lang); } catch { /* storage blocked */ } return; }   // the language switcher: a real page load, and the choice is remembered
  if (splitLang(a.pathname).lang !== PAGE_LANG) return;       // a page of another language is a different build: full load
  e.preventDefault();
  if (a.href === location.href) { scrollTo(0, 0); return; }
  go(a.pathname + a.search);
});

/* ───────── Per-page behaviour ───────── */
function wire(p, byNavigation) {
  const w = p.wire || { t: "none" };
  clearInterval(readTimer);                                   // an article's «read» timer never survives a page change
  if (w.t === "home") wireHome();
  else if (w.t === "series") wireSeries(w.id);
  else if (w.t === "search") wireSearch();
  else if (w.t === "schedule") wireSchedule();
  else if (w.t === "contact") wireContactForm(app);
  else if (w.t === "news") liveData.then(d => fillNews(app.querySelector("#live-news-all"), d, 50, "h2"));
  else if (w.t === "lesson") wireLesson(w, byNavigation);
  else if (w.t === "article") wireArticle();
  wireShelves();
}

// An article page: copy the link, print, share; anonymous counters (a «read» = 30 seconds with the page visible).
function wireArticle() {
  const msg = app.querySelector("#art-msg"), sh = app.querySelector("[data-share]"), id = app.querySelector("[data-aid]")?.dataset.aid, tr = e => trackArticle(id, e, "ar");
  tr("view");
  if (sh && navigator.share) { sh.hidden = false; sh.addEventListener("click", () => { tr("share_native"); navigator.share({ title: sh.dataset.title, text: sh.dataset.text, url: location.origin + location.pathname }).catch(() => {}); }); }   // the phone's own share sheet (WhatsApp, Telegram, …); no third-party script
  app.querySelectorAll("a.sh").forEach(a => a.addEventListener("click", () => { const n = (a.className.match(/\bsh-(whatsapp|telegram|x|facebook)\b/) || [])[1]; if (n) tr("share_" + n); }));
  app.querySelector("[data-print]")?.addEventListener("click", () => { tr("print"); window.print(); });
  app.querySelector("[data-copy]")?.addEventListener("click", () => {
    const url = location.origin + location.pathname, done = () => { tr("copy"); if (msg) { msg.textContent = t("art.copied"); setTimeout(() => { msg.textContent = ""; }, 2500); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => {});
  });
  let seen = 0; readTimer = setInterval(() => { if (document.visibilityState === "visible" && ++seen >= 30) { clearInterval(readTimer); tr("read"); } }, 1000);
}

// A shelf with more books than fit scrolls sideways; a mouse has no swipe, so offer arrows (touch screens keep swiping).
function wireShelves() {
  app.querySelectorAll(".shelf-wrap").forEach(wrap => {
    const sh = wrap.querySelector(".shelf"); if (!sh || wrap.querySelector(".shelf-nav")) return;
    const mk = (cls, label, dir) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "icon-btn shelf-nav " + cls; b.setAttribute("aria-label", label); b.innerHTML = ic("chevron-left", 20);
      b.addEventListener("click", () => sh.scrollBy({ left: dir * sh.clientWidth * 0.8, behavior: "smooth" })); wrap.appendChild(b); return b;
    };
    const more = isLtr() ? mk("r", t("shelf.more"), 1) : mk("l", t("shelf.more"), -1), back = isLtr() ? mk("l", t("shelf.back"), -1) : mk("r", t("shelf.back"), 1);   // physical left/right: RTL pages start at the right, LTR pages at the left
    const update = () => {
      const max = sh.scrollWidth - sh.clientWidth, pos = Math.abs(sh.scrollLeft);
      wrap.classList.toggle("ovf", max > 4); more.hidden = pos >= max - 4; back.hidden = pos <= 4;
    };
    sh.addEventListener("scroll", update, { passive: true }); addEventListener("resize", update); update();
  });
}

// highlight today's column (Makkah time) on the schedule page
function wireSchedule() {
  liveData.then(d => applyNotices(app, d));
  let day = ""; try { day = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "Asia/Riyadh" }).format(new Date()); } catch { return; }
  const i = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(day);
  const el = app.querySelector(`.sched-day[data-days~="${i}"]`);   // a card can serve several weekdays (identical timetable): the chip of today is marked as well
  if (el) { el.classList.add("today"); el.insertAdjacentHTML("afterbegin", '<span class="today-tag">' + t("today.tag") + '</span>'); const c = el.querySelector(`.dchip[data-d="${i}"]`); if (c) c.classList.add("today-chip"); }
  const line = app.querySelector("#live-today"); if (!line) return;
  const cards = [...app.querySelectorAll(".sched-day")];
  const text = card => { const li = [...card.querySelectorAll(".sched-slots li")]; return li.map(x => x.dataset.t).join(t("today.then")) + (li.length && li[li.length - 1].dataset.w ? " — " + li[li.length - 1].dataset.w : ""); };
  const days = cards.flatMap(c => c.dataset.days.split(" ").map(Number).map(d => ({ d, c }))).sort((x, y) => x.d - y.d), nx = days.find(x => x.d > i) || days[0];   // the next weekday that has a timetable
  line.textContent = el ? t("today.line", { text: text(el) }) : nx ? t("today.next", { day: t("weekday.names")[nx.d], text: text(nx.c) }) : "";
  line.hidden = !line.textContent;
}

function wireHome() {
  wireSchedule();
  liveData.then(d => { const box = app.querySelector("#live-news"); if (box && fillNews(box, d, 3)) box.hidden = false; });
  const f = app.querySelector("form.search"); if (!f) return;
  f.addEventListener("submit", e => { e.preventDefault(); const q = cleanQuery(f.q.value); go(href.search() + (q ? "?q=" + encodeURIComponent(q) : "")); });
}

function pills(container, onPick) {
  if (!container) return;
  container.addEventListener("click", e => {
    const b = e.target.closest(".pill"); if (!b) return;
    container.querySelectorAll(".pill").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    onPick(b.dataset.s);
  });
}

function wireSeries(id) {
  const info = seriesInfo(id), q = $("#q"), sort = $("#sort"), out = $("#out"), count = $("#count");
  const st = { q: "", sec: "", sort: oneOf(sort.value, ["new", "old", "num"], "new") };
  const paint = () => { const r = seriesList(info, st); count.textContent = t("count.lessons", { n: fmtNum(r.count) }); out.innerHTML = r.html; };
  q.addEventListener("input", debounce(e => { st.q = cleanQuery(e.target.value); paint(); }));
  sort.addEventListener("change", e => { st.sort = oneOf(e.target.value, ["new", "old", "num"], "new"); paint(); });
  pills($("#secs"), s => { st.sec = s; paint(); });
}

function wireSearch() {
  const params = new URL(location.href).searchParams;
  const st = { q: cleanQuery(params.get("q")), sec: oneOf(params.get("sec"), SECIDS), sort: oneOf(params.get("sort"), ["new", "old"], "new"), shown: PAGE };
  const out = $("#out"), count = $("#count"), q = $("#q");
  const paint = () => {
    const r = searchResults(st);
    count.textContent = r.count ? t("count.results", { n: fmtNum(r.count) }) : "";
    out.innerHTML = r.html + (r.more ? `<button type="button" class="more" id="more">${t("list.more")}</button>` : "");
    const m = $("#more"); if (m) m.onclick = () => { st.shown += PAGE; paint(); m.blur(); };
    const sp = new URLSearchParams(); if (st.q) sp.set("q", st.q); if (st.sec) sp.set("sec", st.sec); if (st.sort !== "new") sp.set("sort", st.sort);
    history.replaceState(null, "", href.search() + (sp.toString() ? "?" + sp : ""));
  };
  q.addEventListener("input", debounce(e => { st.q = cleanQuery(e.target.value); st.shown = PAGE; paint(); }));
  $("#sort").addEventListener("change", e => { st.sort = oneOf(e.target.value, ["new", "old"], "new"); paint(); });
  pills($("#secs"), s => { st.sec = oneOf(s, SECIDS); st.shown = PAGE; paint(); });
  paint();
  if (!st.q && !st.sec && matchMedia("(max-width:900px)").matches) q.focus({ preventScroll: true });
}

function wireLesson(w, byNavigation) {
  const sc = $(".side .scroll"), cur = sc && sc.querySelector(".now");
  if (cur) sc.scrollTop = cur.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - sc.clientHeight / 2;
  $("#share")?.addEventListener("click", e => { navigator.clipboard?.writeText(location.href); e.currentTarget.innerHTML = ic("check", 17) + " " + t("lesson.copied"); });

  const lite = $(".player.lite");   // YouTube is only loaded when the visitor presses play (faster, more private)
  if (lite) lite.querySelector(".lite-play").addEventListener("click", () => {
    const id = safeYt(lite.dataset.yt); if (!id) return;
    const f = document.createElement("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`; f.title = $(".w-title")?.textContent || "";
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; 
    track(id, "watch");
    lite.classList.remove("lite"); lite.replaceChildren(f); f.focus();
  });

  const aud = $("#aud");
  if (aud) {
    let retried = false;
    aud.addEventListener("error", () => {   // dead or blocked file: retry once (archive.org nodes fail transiently), then say so
      if (aud.dataset.alt && aud.src !== aud.dataset.alt) { const t = aud.currentTime; aud.src = aud.dataset.alt; aud.load(); aud.currentTime = t; if (byNavigation) aud.play().catch(() => {}); return; }   // our copy failed: use the original
      if (!retried) { retried = true; const t = aud.currentTime; setTimeout(() => { aud.load(); aud.currentTime = t; if (byNavigation) aud.play().catch(() => {}); }, 1500); return; }
      if ($(".ap-err")) return;
      aud.insertAdjacentHTML("afterend", `<p class="ap-err" role="alert">${t("audio.error", { next: w.next })}</p>`);
    });
    if (byNavigation) aud.play().catch(() => {});       // the visitor just clicked a lesson: start it (never on a cold page load)
    let heard = 0, lastT = 0, counted = false;          // a play counts after 30 s of real listening (seeking forward does not count)
    aud.addEventListener("seeking", () => { lastT = aud.currentTime; });
    aud.addEventListener("timeupdate", () => {
      const t = aud.currentTime, d = t - lastT; lastT = t;
      if (counted || aud.paused || !(d > 0 && d < 5)) return;
      heard += d; if (heard >= 30) { counted = true; track(aud.dataset.lid, "play"); }
    });
    aud.addEventListener("ended", () => { if (w.next) go(w.next); });
    $(".speeds").addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      aud.playbackRate = +b.dataset.v;
      document.querySelectorAll(".speeds button").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    });
  }
}

/* ───────── Chrome: drawer, theme (wired once) ───────── */
const drawer = $("#drawer"), scrim = $("#scrim"), burger = $("#burger"), pageParts = () => document.querySelectorAll("#app, .top, .foot, .bottom");
function setDrawer(open) {
  if (open === drawer.classList.contains("open")) return;
  drawer.classList.toggle("open", open); drawer.setAttribute("aria-hidden", !open); scrim.hidden = !open;
  burger.setAttribute("aria-expanded", open); document.body.classList.toggle("lock", open);
  if (open) {
    // The drawer is mid-transition (visibility) for a moment, so focus() can fail: retry for a few frames, THEN make the rest of the
    // page inert so keyboard and screen readers stay inside the menu (inert before focusing breaks focus in Chromium).
    const focusIn = tries => {
      if (!drawer.classList.contains("open")) return;
      const x = $("#drawer-x"); x.focus();
      if (document.activeElement === x || tries <= 0) pageParts().forEach(e => { e.inert = true; });
      else requestAnimationFrame(() => focusIn(tries - 1));
    };
    requestAnimationFrame(() => focusIn(12));
  } else { pageParts().forEach(e => { e.inert = false; }); burger.focus(); }
}
burger.addEventListener("click", () => setDrawer(!drawer.classList.contains("open")));
scrim.addEventListener("click", () => setDrawer(false));
$("#drawer-x").addEventListener("click", () => setDrawer(false));
$("#bn-more")?.addEventListener("click", e => { e.preventDefault(); setDrawer(true); });
addEventListener("keydown", e => {
  if (!drawer.classList.contains("open")) return;
  if (e.key === "Escape") return setDrawer(false);
  if (e.key !== "Tab") return;                               // focus trap
  const f = [...drawer.querySelectorAll("a[href],button")].filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

const root = document.documentElement, themeBtn = $("#theme");
const isDark = () => root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches;
const paintTheme = () => { const m = document.getElementById("m-theme"); if (m) m.setAttribute("content", isDark() ? "#0f131b" : "#f1e5c8"); themeBtn.innerHTML = ic(isDark() ? "sun" : "moon", 20); themeBtn.setAttribute("aria-label", t(isDark() ? "nav.toLight" : "nav.toDark")); };
themeBtn.addEventListener("click", () => { root.dataset.theme = isDark() ? "light" : "dark"; try { localStorage.setItem("theme", root.dataset.theme); } catch {} paintTheme(); });
paintTheme();

/* ───────── Language suggestion (Arabic pages only, once another language is public) ─────────
   Arabic is the default for everybody. A visitor whose browser languages do NOT include Arabic and start with Urdu or English gets one quiet line offering that
   language; nothing happens automatically. A choice made with the switcher (localStorage "lang") or a dismissal ("langHintDismissed") ends it for good. */
async function suggestLanguage() {
  try {
    if (PAGE_LANG !== "ar" || !switcherOn() || localStorage.getItem("lang") || localStorage.getItem("langHintDismissed")) return;
    const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""]).map(x => String(x).toLowerCase().slice(0, 2));
    if (prefs.includes("ar")) return;
    const pick = prefs.find(x => (x === "ur" || x === "en") && LANGS.indexed.includes(x)); if (!pick) return;
    const link = langLinks(location.pathname).find(x => x.lang === pick); if (!link) return;
    const D = (await import(`/i18n/${pick}.js`)).default;          // the offer is written in the language it offers: its own dictionary (only requested when the banner is about to show)
    if (document.querySelector(".lang-hint")) return;
    const box = document.createElement("div"); box.className = "lang-hint"; box.lang = pick; box.dir = LANG_META[pick].dir; box.setAttribute("role", "region"); box.setAttribute("aria-label", D["lang.switch"]);
    const msg = document.createElement("span"); msg.textContent = D["lang.hint.msg"];
    const go = document.createElement("a"); go.className = "btn sm"; go.textContent = D["lang.hint.go"]; go.href = link.href + location.search; go.dataset.lang = pick; go.hreflang = pick;
    const x = document.createElement("button"); x.type = "button"; x.className = "lang-hint-x"; x.textContent = "×"; x.setAttribute("aria-label", D["lang.hint.close"]);
    x.addEventListener("click", () => { try { localStorage.setItem("langHintDismissed", "1"); } catch { /* ignore */ } box.remove(); });
    box.append(msg, go, x);
    document.getElementById("live-banner").after(box);
  } catch { /* the suggestion is optional */ }
}

/* ───────── Boot ───────── */
suggestLanguage();
liveData.then(d => renderBanners(document.getElementById("live-banner"), d));
const getJSON = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
const hasBio = !!document.querySelector(`a[href="${href.about()}"]`), hasSchedule = !!document.querySelector(`a[href="${href.schedule()}"]`), hasHome = !!document.querySelector("#live-banner[data-home]"), hasArticles = !!document.querySelector(`a[href="${href.articles()}"]`);   // the build links /about/ only when data/bio.json exists: no 404 request while the bio is dormant
Promise.all([langReady, getJSON("/catalogue.json"), getJSON("/data/library.json"), hasBio ? (PAGE_LANG === "ar" ? getJSON("/data/bio.json") : getJSON(`/data/bio.${PAGE_LANG}.json`).then(b => b ? { b, l: PAGE_LANG } : getJSON("/data/bio.json").then(a => a && { b: a, l: "ar" }))) : null, hasSchedule ? getJSON("/data/schedule.json") : null, hasHome ? getJSON("/data/home.json") : null, hasArticles ? getJSON("/data/articles.json") : null]).then(([, cat, lib, bio, schedule, home, articles]) => {
  if (!cat) throw new Error("no catalogue");
  init(cat, lib || {}, bio && bio.b ? bio.b : bio, null, schedule, home, articles);
  if (bio && bio.b) setBio(bio.b, bio.l);
  const legacy = () => { if (location.hash.startsWith("#/")) { history.replaceState(null, "", hashToPath(location.hash)); return true; } return false; };   // old shared links (#/watch/ID …)
  legacy();
  addEventListener("hashchange", () => { if (legacy()) route(false); });
  route(true);
}).catch(() => { /* the pre-rendered page stays as it is; only search/filters/players need the data */ });
