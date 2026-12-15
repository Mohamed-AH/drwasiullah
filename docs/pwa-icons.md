# Home-screen icon and "add to home screen" (iOS and Android)

What the site ships (all generated, nothing to maintain by hand):

| Piece | File / tag | Notes |
|---|---|---|
| Apple icon | `site/apple-touch-icon.png`, `<link rel="apple-touch-icon">` | 180x180, opaque RGB (iOS paints transparency black), square corners (iOS rounds them) |
| Android / Chrome icons | `site/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | the maskable one keeps the star inside the 80 % safe circle |
| Web app manifest | `dist/manifest.webmanifest`, written by `scripts/build.mjs` | name = the team-approved site name, `short_name` = dictionary key `pwa.short`, standalone, parchment colours |
| Label under the icon | `<meta name="apple-mobile-web-app-title">` and `short_name`, key **`pwa.short`** in `site/js/i18n.js` | «موقع الشيخ وصي الله» (chosen by the owner). iOS cuts long labels with «…» |
| iOS web-app tags | `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=default` | `default` = a normal light status bar, safe on every iPhone incl. iOS 15 |
| Tab / Google icon | `site/favicon.svg`, `site/favicon.ico` (32 + 48 px) | simplified star on a rounded red tile |
| `theme-color` | `<meta id="m-theme">`, set by `site/js/theme-init.js` and the theme button | parchment `#f1e5c8` in the light theme, ink `#0f131b` in the dark one (also follows the OS setting) |

The tags are one placeholder, `{{PWAHEAD}}`, in `site/shell.html`, filled by the build for **every** page type (pages, 404, English article pages).

**No service worker, on purpose.** A caching worker could show stale pages after a Publish, and offline use is not needed. Android can install without one.
**No iOS splash images** (`apple-touch-startup-image`): they need about ten sizes; the manifest's `background_color` is used.

## Changing the icon
`node scripts/make_icons.mjs` redraws every icon from the seal geometry in that file (needs Playwright + ffmpeg) and overwrites the files above; commit the results. The design is the "red tile": cream eight-pointed star, thin red ring and centre, on the rubric red of the site. The star may never leave the safe circle (the script refuses, and `tests/pwa_check.mjs` checks it).
iOS caches the icon hard. After a change, delete the old home-screen shortcut and add it again.

## Testing on a real iPhone (cannot be done from the build environment)
1. Safari → open https://drwasiullah.com → Share → **Add to Home Screen**. The name offered should be «موقع الشيخ وصي الله» and the icon the red tile (not a page screenshot).
2. Open it from the home screen. Check: the status bar is readable, the header is not hidden under the notch, links between pages work, audio plays, the lesson «تحميل» button behaves (downloads in standalone mode can differ from Safari), and external links (YouTube, Mixlr) open.
3. Dark mode: switch the phone to dark and reopen; the site follows it.
If anything looks wrong in standalone mode, the quick rollback is to remove `apple-mobile-web-app-capable` (the shortcut then opens in Safari with the same icon).

Tests: `node scripts/build.mjs && node tests/pwa_check.mjs` (tags on every page type, manifest, icon sizes, opaque Apple icon, safe zone, Chromium installability, theme-color).
