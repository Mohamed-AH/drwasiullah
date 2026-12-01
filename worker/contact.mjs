/* POST /api/contact {name, email, message, website, ts}: the «تواصل معنا» form. The Worker checks the message and mails it with Cloudflare's send_email binding
   (env.MAIL) to the address in the secret CONTACT_TO (a Cloudflare Email Routing destination, verified once in the dashboard; it is a secret because the repo is public).
   The visitor's address goes into Reply-To, so «Reply» in the mailbox answers the visitor. Nothing is stored: no database, no log of the message.
   Spam: same-origin only, a hidden field (website) that humans leave empty, a minimum time on the form (ts), size limits, at most 3 links, and 3 messages per hour per
   visitor (a hashed IP kept only as an edge-cache key for an hour). A bot gets the same «ok» answer as a person, so it learns nothing.
   Pure functions (validate, buildMime) are exported for the tests; the handler takes an optional `send` so tests need no Cloudflare. */

export const FROM = "contact@drwasiullah.com";            // a sender on the zone that has Email Routing
const SUBJECT = "رسالة جديدة من الموقع";
const FROM_NAME = "موقع الشيخ";
export const LIMITS = { name: 80, email: 120, message: 2000, minMessage: 10, links: 3, perHour: 3, minMs: 3000, maxMs: 6 * 3600e3, body: 8000 };

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‎‏‪-‮⁦-⁩]/g;      // control and bidi characters
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/* -> { ok: true, v: {name, email, message} } | { ok: false, error: "invalid" } | { ok: false, bot: true } (the caller pretends success for a bot) */
export function validate(b, now = Date.now()) {
  if (!b || typeof b !== "object") return { ok: false, error: "invalid" };
  if (typeof b.website === "string" && b.website.trim() !== "") return { ok: false, bot: true };           // the hidden field was filled
  const ts = Number(b.ts);
  if (!Number.isFinite(ts) || now - ts < LIMITS.minMs) return { ok: false, bot: true };                    // sent faster than a person can write
  if (now - ts > LIMITS.maxMs) return { ok: false, error: "invalid" };                                      // an old form: ask the visitor to try again
  const s = (x, n) => (typeof x === "string" ? x.replace(CTRL, "") : "").slice(0, n * 2);
  const name = s(b.name, LIMITS.name).replace(/\s+/g, " ").trim();
  const email = s(b.email, LIMITS.email).trim();
  const message = s(b.message, LIMITS.message).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!name || name.length > LIMITS.name || email.length > LIMITS.email || !EMAIL.test(email)) return { ok: false, error: "invalid" };
  if (message.length < LIMITS.minMessage || message.length > LIMITS.message) return { ok: false, error: "invalid" };
  if ((message.match(/https?:\/\//gi) || []).length > LIMITS.links) return { ok: false, bot: true };
  return { ok: true, v: { name, email, message } };
}

const b64 = s => { const u = new TextEncoder().encode(s); let bin = ""; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(bin); };
const word = s => `=?UTF-8?B?${b64(s)}?=`;                                      // RFC 2047 encoded word (each one stays under 75 characters)
const wrap = s => s.replace(/.{1,76}/g, "$&\r\n");

/* the raw message (CRLF, 7-bit headers, UTF-8 body in base64) */
export function buildMime({ name, email, message }, { to, id, date = new Date() }) {
  const body = `الاسم: ${name}\nالبريد: ${email}\n\n${message}\n`;
  return [
    `From: ${word(FROM_NAME)} <${FROM}>`, `To: ${to}`, `Reply-To: ${email}`, `Subject: ${word(SUBJECT)}`,
    `Date: ${date.toUTCString()}`, `Message-ID: <${id}@drwasiullah.com>`, "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(body)),
  ].join("\r\n");
}

const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });

async function ipKey(request, url) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!ip) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + "|" + new Date().toISOString().slice(0, 13)));
  return new Request(url.origin + "/__rl/contact/" + [...new Uint8Array(d)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join(""));
}
const cacheOf = () => (typeof caches !== "undefined" ? caches.default : null);

async function defaultSend(env, to, raw) {
  const { EmailMessage } = await import("cloudflare:email");                      // only exists inside Workers
  await env.MAIL.send(new EmailMessage(FROM, to, raw));
}

export async function handleContact(request, env, url, { send, now = Date.now() } = {}) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const origin = request.headers.get("origin");
  let same = request.headers.get("sec-fetch-site") === "same-origin";
  if (!same && origin) { try { same = new URL(origin).host === url.host; } catch { /* malformed */ } }
  if (!same) return new Response(null, { status: 403 });
  if (+request.headers.get("content-length") > LIMITS.body) return json(413, { ok: false, error: "invalid" });
  let b;
  try { const txt = await request.text(); if (txt.length > LIMITS.body) return json(413, { ok: false, error: "invalid" }); b = JSON.parse(txt); } catch { return json(400, { ok: false, error: "invalid" }); }
  const r = validate(b, now);
  if (r.bot) return json(200, { ok: true });
  if (!r.ok) return json(400, { ok: false, error: r.error });
  const to = typeof env.CONTACT_TO === "string" ? env.CONTACT_TO.trim() : "";
  if (!to || (!send && !(env.MAIL && env.MAIL.send))) return json(503, { ok: false, error: "unavailable" });
  const cache = cacheOf(), key = cache ? await ipKey(request, url) : null;
  if (cache && key) {
    const hit = await cache.match(key);
    if (hit && (Number(await hit.text()) || 0) >= LIMITS.perHour) return json(429, { ok: false, error: "rate" });
  }
  try {
    const raw = buildMime(r.v, { to, id: crypto.randomUUID() });
    await (send ? send(FROM, to, raw) : defaultSend(env, to, raw));
  } catch (e) { console.error("contact send failed:", e && e.message); return json(502, { ok: false, error: "send" }); }
  if (cache && key) {
    try {
      const hit = await cache.match(key), n = (hit ? Number(await hit.text()) || 0 : 0) + 1;
      await cache.put(key, new Response(String(n), { headers: { "cache-control": "max-age=3600" } }));
    } catch { /* the limit is best effort */ }
  }
  return json(200, { ok: true });
}
