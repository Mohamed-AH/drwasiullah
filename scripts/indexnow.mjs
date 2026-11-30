#!/usr/bin/env node
/* IndexNow: tells Bing, Yandex and the other IndexNow search engines that pages are new or changed, so they crawl them in minutes (Google does not take part:
   use Search Console «طلب الفهرسة» for Google). The key is a public file at the site root (site/<key>.txt, 32 hex characters) proving we own the site.
     node scripts/indexnow.mjs --before old.json --after new.json [--site site] [--dry]
   Pings the articles that are new or changed between the two articles.json files (plus /articles/); nothing to do = no request. Never fails a Publish (exit 0). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HOST = "drwasiullah.com";
export function changedUrls(before, after) {
  const b = new Map(((before && before.articles) || []).map(a => [a.id, JSON.stringify(a)])), urls = [];
  for (const a of (after && after.articles) || []) if (/^[a-z0-9][a-z0-9-]{1,59}$/.test(a.id) && b.get(a.id) !== JSON.stringify(a)) urls.push(`https://${HOST}/article/${a.id}/`);
  return urls.length ? [...urls, `https://${HOST}/articles/`, `https://${HOST}/`] : [];
}
export function findKey(siteDir) {
  const f = fs.readdirSync(siteDir).find(n => /^[0-9a-f]{32}\.txt$/.test(n));
  return f && fs.readFileSync(path.join(siteDir, f), "utf8").trim() === f.slice(0, -4) ? f.slice(0, -4) : "";
}
export async function ping(urls, key, fetcher = fetch) {
  const r = await fetcher("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList: urls }) });
  return r.status;                                                                                      // 200/202 = accepted
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = n => { const i = process.argv.indexOf("--" + n); return i < 0 ? null : process.argv[i + 1]; };
  const rd = f => { try { return f ? JSON.parse(fs.readFileSync(f, "utf8")) : null; } catch { return null; } };
  const site = arg("site") || "site", urls = changedUrls(rd(arg("before")), rd(arg("after"))), key = findKey(site);
  if (!urls.length) console.log("IndexNow: no new or changed articles");
  else if (!key) console.log("IndexNow: no key file in", site, "(skipped)");
  else if (process.argv.includes("--dry")) console.log("IndexNow (dry):", urls.join(" "));
  else { try { console.log("IndexNow:", await ping(urls, key), urls.length, "urls"); } catch (e) { console.log("IndexNow failed (ignored):", e.message); } }
}
