/* The English article page needs only four small behaviours (no catalogue, no router): theme switch, copy link, print, native share. Loaded as a module by /en/article/<id>/ only. */
import { EN } from "./art_en.js";
const $ = s => document.querySelector(s), root = document.documentElement;
const isDark = () => root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches;
const themeBtn = $("#theme");
const sun = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-2.93 1.41-1.41m11.32-11.32 1.41-1.41M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41"/></svg>';
if (themeBtn) {
  const moon = themeBtn.innerHTML;
  const paint = () => { themeBtn.innerHTML = isDark() ? sun : moon; };
  paint();
  themeBtn.addEventListener("click", () => { root.dataset.theme = isDark() ? "light" : "dark"; try { localStorage.setItem("theme", root.dataset.theme); } catch {} paint(); });
}
const id = document.querySelector("[data-aid]")?.dataset.aid;
const tr = e => { try { if (/^[a-z0-9][a-z0-9-]{1,59}$/.test(id || "")) navigator.sendBeacon("/api/aevent", new Blob([JSON.stringify({ a: id, l: "en", e })], { type: "text/plain" })); } catch { /* counting must never break the page */ } };   // anonymous article counters, see /api/aevent
tr("view");
const msg = $("#art-msg"), sh = $("[data-share]");
if (sh && navigator.share) { sh.hidden = false; sh.addEventListener("click", () => { tr("share_native"); navigator.share({ title: sh.dataset.title, text: sh.dataset.text, url: location.origin + location.pathname }).catch(() => {}); }); }
document.querySelectorAll("a.sh").forEach(a => a.addEventListener("click", () => { const n = (a.className.match(/\bsh-(whatsapp|telegram|x|facebook)\b/) || [])[1]; if (n) tr("share_" + n); }));
$("[data-print]")?.addEventListener("click", () => { tr("print"); window.print(); });
$("[data-copy]")?.addEventListener("click", () => {
  const done = () => { tr("copy"); if (msg) { msg.textContent = EN.copied; setTimeout(() => { msg.textContent = ""; }, 2500); } };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.origin + location.pathname).then(done, () => {});
});
let seen = 0; const readTimer = setInterval(() => { if (document.visibilityState === "visible" && ++seen >= 30) { clearInterval(readTimer); tr("read"); } }, 1000);   // a «read» = 30 seconds with the page visible
