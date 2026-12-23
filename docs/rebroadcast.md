# 24-hour channel card («بث متواصل ٢٤ ساعة»)

A small player (recorded lessons, «عربي | اردو») that is **not part of this repository**: its script is served at `https://drwasiullah.com/rebroadcast/mini.js`. This repo only carries the three hooks it needs:

| Hook | Where | Notes |
|---|---|---|
| `<div id="dj-live"></div>` | `site/js/views.js`, start of the **latest-lessons block** of the home page | the card mounts here and takes the site's colours and the light/dark switch. With the «أحدث المواد» block switched off in the portal, or on any other page, the script shows a slim bar at the bottom instead. Move the line in `home()` if a higher position is wanted |
| `<script src="/rebroadcast/mini.js" defer></script>` | `site/shell.html`, just before `</body>` | every page type; the site navigates client-side, so it loads once per visit |
| CSP | `site/_headers` | `media-src` + `https://darsjeddah.com`; `connect-src` + `https://sheikhs-listeners.emah84.workers.dev` (the listener counter). `media.drwasiullah.com`, the site's own audio host, was already allowed. Nothing else was widened |

- The site has **no service worker** (and `tests/rebroadcast_check.mjs` fails if one appears), so nothing intercepts `/rebroadcast/*`. Do not add a redirect or header rule for that path here.
- The file is not in `dist/`, so `tests/dist_imports_check.mjs` skips `/rebroadcast/` on purpose. If it is ever not served, every page logs one 404 for it and the card does not appear (nothing else breaks).
- If the card plays nothing or shows no data, open the browser console: a CSP violation names the host to add (for example `darsjeddah.com` under `connect-src` if the player reads a list from it).
- Tests: `node scripts/build.mjs && node tests/rebroadcast_check.mjs`.
