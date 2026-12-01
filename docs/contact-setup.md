# «تواصل معنا» — contact form setup (one-time, Cloudflare dashboard)

How it works: a visitor fills the form (footer card or mobile menu → dialog, or `/contact/`) → the public Worker (`worker/contact.mjs`, route `/api/contact`)
checks it and mails it through Cloudflare **Email Routing** to the team's own mailbox. «Reply» in that mailbox answers the visitor (Reply-To).
Nothing is stored on the site: no database row, no log of the message. `contact@drwasiullah.com` is the public address (shown only if sending fails).

## Steps (owner)
1. Cloudflare → the `drwasiullah.com` zone → **Email → Email Routing** → *Enable* (it adds the MX and SPF records; accept them).
2. **Destination addresses** → add the team's mailbox → open the verification mail it sends there and confirm.
3. **Routing rules** → *Custom address* `contact@drwasiullah.com` → *Send to* the same mailbox. (This also forwards mail written directly to contact@.)
4. After the code is merged and deployed, store the mailbox as a **secret** of the public Worker (it is a secret because this repository is public; never write it in a file):
   `npx wrangler secret put CONTACT_TO`  (paste the mailbox when asked). Then redeploy the public site (merge to `main`, or `npx wrangler deploy`).
   The `send_email` binding `MAIL` is already in `wrangler.jsonc`.
5. Test: open the site, footer → «تواصل معنا», send a message after a few seconds. It should arrive within a minute, with the visitor's address in Reply-To.
   If the form says it could not send: check the secret exists, the destination is *Verified*, and Email Routing is *Enabled*; Workers → `drwasiullah` → Logs shows «contact send failed».

## Spam protection (no CAPTCHA)
Same-origin only · a hidden field humans never fill · the form must have been open ≥ 3 s · ≤ 2,000 characters, ≤ 3 links · 3 messages per hour per visitor
(hashed IP used only as an hour-long edge-cache key, never stored) · bots receive the same «sent» answer as people.

## Not testable outside Cloudflare
The real delivery (Email Routing, the verified destination). Everything before the hand-off is tested: `node tests/contact_check.mjs`, `node tests/contact_browser.mjs`.
