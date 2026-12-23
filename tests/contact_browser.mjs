// «تواصل معنا» in a real browser: the /contact/ page, the dialog from the footer and from the mobile drawer, validation, the thank-you, spam timing, axe, no console errors.
// Serves dist/ itself and answers POST /api/contact with the real worker/contact.mjs (mail is captured, not sent).   node scripts/build.mjs && node tests/contact_browser.mjs
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { handleContact } from "../worker/contact.mjs";
const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const DIST = path.resolve("dist"), MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const mails = [];
const server = http.createServer(async (rq, rs) => {
  const u = new URL(rq.url, "http://localhost");
  if (u.pathname === "/api/contact") {
    const chunks = []; for await (const c of rq) chunks.push(c);
    const origin = "http://" + rq.headers.host, url = new URL(u.pathname, origin);
    const r = await handleContact(new Request(url, { method: rq.method, headers: { "content-type": "application/json", "sec-fetch-site": rq.headers["sec-fetch-site"] || "", "content-length": String(Buffer.concat(chunks).length) }, body: rq.method === "POST" ? Buffer.concat(chunks) : undefined }),
      { CONTACT_TO: "owner@example.org", MAIL: { send() {} } }, url, { send: async (f, t, raw) => { mails.push({ f, t, raw }); } });
    rs.writeHead(r.status, Object.fromEntries(r.headers)); return rs.end(Buffer.from(await r.arrayBuffer()));
  }
  if (u.pathname === "/api/live") { rs.writeHead(200, { "content-type": "application/json" }); return rs.end('{"banners":[],"announcements":[],"notices":[]}'); }
  let f = path.join(DIST, decodeURIComponent(u.pathname)); if (f.endsWith(path.sep) || (fs.existsSync(f) && fs.statSync(f).isDirectory())) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { rs.writeHead(404); return rs.end("404"); }
  rs.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); rs.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, r));
const BASE = "http://localhost:" + server.address().port;
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FAIL " + m); } else console.log("ok   " + m); };
const browser = await chromium.launch();
const axe = async (page, label) => {
  await page.evaluate(src => { (0, eval)(src); }, axeSrc);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"], resultTypes: ["violations"] })).violations.map(x => x.id + " " + x.nodes.map(n => n.target.join(" ")).join("|")));
  ok(v.length === 0, `axe 0 violations: ${label}` + (v.length ? " -> " + v.join("; ") : ""));
};
const fill = async (page, name = "عبد الله", email = "reader@example.com", message = "السلام عليكم، أريد أن أسأل عن ترتيب الدروس.") => {
  const f = page.locator("form.cform").last();
  await f.locator("[name=name]").fill(name); await f.locator("[name=email]").fill(email); await f.locator("[name=message]").fill(message);
};

for (const [theme, w, h] of [["light", 1280, 800], ["dark", 390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  await ctx.addInitScript(t => localStorage.setItem("theme", t), theme);
  const errs = []; const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error" && !m.text().includes("502") && !m.text().includes("/rebroadcast/mini.js") && !m.location().url.endsWith("/rebroadcast/mini.js")) errs.push(m.text()); });   // /rebroadcast/mini.js is served outside the repo, so this local server has no such file   // the 502 is the failure test on purpose page.on("pageerror", e => errs.push(String(e)));
  const tag = `[${theme} ${w}px]`;

  /* the page */
  await page.goto(BASE + "/contact/"); await page.waitForSelector("form.cform");
  ok(await page.locator("h1").innerText() === "تواصل معنا", `${tag} /contact/ shows the title`);
  ok((await page.locator("form.cform label").count()) >= 3 && (await page.locator(".cf-hp input").boundingBox()).x > w || (await page.locator(".cf-hp input").boundingBox()).x < 0, `${tag} labelled fields; the honeypot is not visible`);
  await axe(page, `${tag} /contact/`);
  await page.locator("form.cform button[type=submit]").click();
  ok((await page.locator(".cf-st").innerText()).includes("راجع الحقول") && (await page.locator("[aria-invalid]").count()) === 3, `${tag} empty submit -> message + 3 fields marked`);
  mails.length = 0;
  await fill(page, "عبد الله", "reader@example.com", "رسالة سريعة جدا قبل الوقت");
  await page.locator("form.cform button[type=submit]").click(); await page.waitForSelector(".cf-ok");
  ok(mails.length === 0, `${tag} a submit faster than 3 s shows thanks but sends nothing`);

  /* a real submit from the page after the minimum time */
  await page.goto(BASE + "/contact/"); await page.waitForSelector("form.cform"); await fill(page); await page.waitForTimeout(3200);
  await page.locator("form.cform button[type=submit]").click(); await page.waitForSelector(".cf-ok");
  ok((await page.locator(".cf-ok").innerText()).includes("شكرًا لك") && mails.length === 1, `${tag} valid submit -> thank-you and one mail`);
  const raw = mails[0].raw, text = Buffer.from(raw.split("\r\n\r\n")[1].replace(/\s+/g, ""), "base64").toString("utf8");
  ok(raw.includes("Reply-To: reader@example.com") && text.includes("عبد الله") && text.includes("ترتيب الدروس"), `${tag} mail has Reply-To and the Arabic text intact`);
  ok(await page.evaluate(() => document.activeElement.classList.contains("cf-ok")), `${tag} focus moves to the thank-you`);

  /* the dialog from the footer */
  await page.goto(BASE + "/library/"); await page.waitForSelector(".foot a.fc-contact");
  await page.locator(".foot a.fc-contact").scrollIntoViewIfNeeded(); await page.locator(".foot a.fc-contact").click();
  await page.waitForSelector("dialog.cdlg[open] form.cform");
  ok(page.url().endsWith("/library/"), `${tag} footer button opens the dialog without leaving the page`);
  ok(await page.evaluate(() => document.activeElement.name === "name"), `${tag} focus starts in the first field`);
  const box = await page.locator("dialog.cdlg").boundingBox();
  ok(box.x >= 0 && box.x + box.width <= w + 0.5 && box.y >= 0 && box.y + box.height <= h + 0.5, `${tag} dialog fits the screen`);
  await axe(page, `${tag} dialog open`);
  await page.keyboard.press("Escape");
  ok(!(await page.locator("dialog.cdlg[open]").count()) && await page.evaluate(() => !!document.activeElement.closest(".fc-contact")), `${tag} Esc closes it and focus returns to the footer button`);
  await page.locator(".foot a.fc-contact").click(); await page.waitForSelector("dialog.cdlg[open]");
  await page.locator("dialog.cdlg .icon-btn").click();
  ok(!(await page.locator("dialog.cdlg[open]").count()), `${tag} the close button works`);
  await page.locator(".foot a.fc-contact").click(); await page.waitForSelector("dialog.cdlg[open]");
  await page.mouse.click(3, 3);
  ok(!(await page.locator("dialog.cdlg[open]").count()), `${tag} a click on the backdrop closes it`);

  /* send from the dialog */
  mails.length = 0;
  await page.locator(".foot a.fc-contact").click(); await page.waitForSelector("dialog.cdlg[open] form.cform"); await fill(page); await page.waitForTimeout(3200);
  await page.locator("dialog.cdlg button[type=submit]").click(); await page.waitForSelector("dialog.cdlg .cf-ok");
  ok(mails.length === 1, `${tag} sent from the dialog`);
  await page.keyboard.press("Escape");

  /* a server failure shows the address */
  await page.route("**/api/contact", r => r.fulfill({ status: 502, contentType: "application/json", body: '{"ok":false}' }));
  await page.locator(".foot a.fc-contact").click(); await page.waitForSelector("dialog.cdlg[open] form.cform"); await fill(page);
  await page.locator("dialog.cdlg button[type=submit]").click(); await page.waitForFunction(() => document.querySelector("dialog.cdlg .cf-st")?.textContent.includes("contact@drwasiullah.com"));
  ok(!(await page.locator("dialog.cdlg button[type=submit]").isDisabled()), `${tag} on failure the message names contact@drwasiullah.com and the button is usable again`);
  await page.unroute("**/api/contact"); await page.keyboard.press("Escape");

  /* the mobile drawer */
  if (w < 900) {
    await page.goto(BASE + "/"); await page.waitForSelector("#burger"); await page.locator("#burger").click(); await page.waitForSelector("#drawer.open");
    await page.locator('#drawer a[href="/contact/"]').click(); await page.waitForSelector("dialog.cdlg[open] form.cform");
    ok(!(await page.locator("#drawer.open").count()) && page.url() === BASE + "/", `${tag} the drawer item closes the drawer and opens the dialog`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.body.classList.contains("lock"));
    ok(await page.evaluate(() => !document.querySelector("#app").inert), `${tag} page is usable again after closing`);
    const hs = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth); ok(!hs, `${tag} no horizontal scroll`);
  }
  /* a middle-click / new-tab style open still works: the link is a real URL */
  ok(await page.locator('.foot a.fc-contact').getAttribute("href") === "/contact/", `${tag} the button is a real link to /contact/`);
  ok(errs.length === 0, `${tag} no console errors` + (errs.length ? ": " + errs.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(bad ? `\n${bad} FAILED` : "\nall contact browser checks passed");
process.exit(bad ? 1 : 0);
