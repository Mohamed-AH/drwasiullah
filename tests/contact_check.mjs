// «تواصل معنا»: validation, MIME, spam rules and the handler (no Cloudflare needed: `send` is injected).   node tests/contact_check.mjs
import { validate, buildMime, handleContact, FROM, LIMITS } from "../worker/contact.mjs";
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FAIL " + m); } else console.log("ok   " + m); };
const NOW = 1_800_000_000_000, OLD = NOW - 10_000;
const good = { name: "محمد", email: "reader@example.com", message: "السلام عليكم ورحمة الله، عندي سؤال عن الدرس.", website: "", ts: OLD };

ok(validate(good, NOW).ok, "a normal message passes");
ok(validate({ ...good, website: "http://spam" }, NOW).bot, "honeypot filled -> bot");
ok(validate({ ...good, ts: NOW - 500 }, NOW).bot, "sent in under 3 s -> bot");
ok(validate({ ...good, ts: undefined }, NOW).bot, "no timestamp -> bot");
ok(validate({ ...good, ts: NOW - 7 * 3600e3 }, NOW).error === "invalid", "a form open for 7 h -> try again");
ok(validate({ ...good, email: "not-an-email" }, NOW).error === "invalid", "bad email");
ok(validate({ ...good, email: "a@b.com\r\nBcc: x@y.com" }, NOW).error === "invalid", "header injection in the email is refused");
ok(validate({ ...good, name: "  " }, NOW).error === "invalid", "empty name");
ok(validate({ ...good, message: "قصير" }, NOW).error === "invalid", "message shorter than 10 characters");
ok(validate({ ...good, message: "x".repeat(LIMITS.message + 1) }, NOW).error === "invalid", "message longer than 2000");
ok(validate({ ...good, message: "http://a.com http://b.com http://c.com http://d.com مرحبا" }, NOW).bot, "more than 3 links -> bot");
const clean = validate({ ...good, name: "علي‮\r\nBcc: x", message: "السطر الأول\r\n\r\n\r\n\r\nالسطر الثاني بعد فراغ" }, NOW);
ok(clean.ok && !/[\r‮]/.test(clean.v.name) && !clean.v.name.includes("\n") && !/\n{3}/.test(clean.v.message), "control/bidi characters and CR/LF stripped, blank lines collapsed");
ok(!validate(null, NOW).ok && !validate("x", NOW).ok, "non-object body refused");

const to = "owner@example.org", raw = buildMime(validate(good, NOW).v, { to, id: "abc", date: new Date(NOW) });
const [head, body] = raw.split("\r\n\r\n");
ok(/^[\x20-\x7e\r\n]*$/.test(head), "headers are pure ASCII (Arabic is encoded)");
ok(head.includes(`Reply-To: ${good.email}`) && head.includes(`To: ${to}`) && head.includes(`<${FROM}>`) && head.includes("Message-ID: <abc@drwasiullah.com>"), "From / To / Reply-To / Message-ID");
const word = /Subject: =\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/.exec(head);
ok(word && word[0].length - 9 <= 75 && Buffer.from(word[1], "base64").toString("utf8") === "رسالة جديدة من الموقع", "subject is one valid encoded word (<= 75 chars)");
ok(body.split("\r\n").every(l => l.length <= 76), "body lines are at most 76 characters");
const text = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
ok(text.includes("الاسم: محمد") && text.includes(`البريد: ${good.email}`) && text.includes("عندي سؤال عن الدرس"), "the body decodes to the name, email and message");

/* handler */
const url = new URL("https://drwasiullah.com/api/contact");
const req = (b, h = {}, m = "POST") => new Request(url, { method: m, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "cf-connecting-ip": "203.0.113.7", ...h }, body: m === "POST" ? JSON.stringify(b) : undefined });
const sent = [], send = async (f, t, r) => { sent.push({ f, t, r }); };
const env = { CONTACT_TO: to, MAIL: { send() {} } };
let r = await handleContact(req(good), env, url, { send, now: NOW });
ok(r.status === 200 && (await r.json()).ok && sent.length === 1 && sent[0].f === FROM && sent[0].t === to, "valid message -> 200 and one mail to CONTACT_TO");
r = await handleContact(req({ ...good, website: "x" }), env, url, { send, now: NOW });
ok(r.status === 200 && sent.length === 1, "a bot gets «ok» but nothing is sent");
r = await handleContact(req(good, { "sec-fetch-site": "cross-site", origin: "https://evil.example" }), env, url, { send, now: NOW });
ok(r.status === 403 && sent.length === 1, "cross-site POST refused");
r = await handleContact(req(null, {}, "GET"), env, url, { send, now: NOW });
ok(r.status === 405, "GET -> 405");
r = await handleContact(req({ ...good, email: "bad" }), env, url, { send, now: NOW });
ok(r.status === 400 && (await r.json()).error === "invalid", "invalid -> 400");
r = await handleContact(req(good), {}, url, { now: NOW });
ok(r.status === 503, "no CONTACT_TO / no MAIL binding -> 503");
r = await handleContact(req(good), env, url, { send: async () => { throw new Error("boom"); }, now: NOW });
ok(r.status === 502 && (await r.json()).error === "send", "a failing send -> 502 (the page shows the address)");
r = await handleContact(new Request(url, { method: "POST", headers: { "sec-fetch-site": "same-origin" }, body: "{not json" }), env, url, { send, now: NOW });
ok(r.status === 400, "malformed JSON -> 400");
r = await handleContact(req({ ...good, message: "ا".repeat(9000) }), env, url, { send, now: NOW });
ok(r.status === 413, "huge body -> 413");

/* rate limit: a tiny cache stands in for caches.default */
const store = new Map();
globalThis.caches = { default: { match: async k => store.has(k.url) ? new Response(store.get(k.url)) : undefined, put: async (k, v) => { store.set(k.url, await v.text()); } } };
sent.length = 0;
const codes = []; for (let i = 0; i < 5; i++) codes.push((await handleContact(req(good), env, url, { send, now: NOW })).status);
ok(codes.join() === "200,200,200,429,429" && sent.length === 3, "3 messages per hour per visitor, then 429 (" + codes + ")");
r = await handleContact(req(good, { "cf-connecting-ip": "198.51.100.9" }), env, url, { send, now: NOW });
ok(r.status === 200, "another visitor is not limited");
ok(![...store.keys()].some(k => k.includes("203.0.113")), "the IP address itself is never stored (hash only)");

console.log(bad ? `\n${bad} FAILED` : "\nall contact checks passed");
process.exit(bad ? 1 : 0);
