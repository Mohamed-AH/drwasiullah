/* Draws the app icons from the site's seal (two rounded squares, one turned 45 degrees = the eight-pointed star of styles.css .seal) and writes:
     site/apple-touch-icon.png        180x180, OPAQUE and square (iOS fills transparency with black and rounds the corners itself)
     site/icons/icon-192.png, icon-512.png            "any" icons of the manifest
     site/icons/icon-maskable-512.png                 same art; the star stays inside the 80 % safe circle Android crops to
     site/favicon.svg, site/favicon.ico (32 + 48)     browser tabs, Google results
   Design "C, red tile": cream star on the rubric-red field, a thin red ring and a red centre. No letters (the seal is blank by the owner's decision).
     node scripts/make_icons.mjs         (needs Playwright + Chromium and ffmpeg; the outputs are committed, run it only when the design changes) */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

export const COLORS = { red: "#a8321f", paper: "#f1e5c8" };                  // --rubric-fill and --paper of site/styles.css
/* geometry in a 1024 x 1024 box */
export const STAR = { side: 540, radius: 44, ring: 330, ringStroke: 12, core: 110 };
export const STAR_TIP = (STAR.side / 2) * Math.SQRT2 - STAR.radius * (Math.SQRT2 - 1);   // distance from the centre to a point of the star (rounded corner included)
export const SAFE_RADIUS = 1024 * 0.4;                                        // the circle every launcher must keep (maskable icons: 80 % of the width)

const star = (side, r, attrs) => `<g ${attrs}><rect x="${-side / 2}" y="${-side / 2}" width="${side}" height="${side}" rx="${r}"/><rect x="${-side / 2}" y="${-side / 2}" width="${side}" height="${side}" rx="${r}" transform="rotate(45)"/></g>`;
const art = ({ ring = true } = {}) =>
  `<g transform="translate(512 512)">${star(STAR.side, STAR.radius, `fill="${COLORS.paper}"`)}` +
  (ring ? `${star(STAR.ring, 28, `fill="none" stroke="${COLORS.red}" stroke-width="${STAR.ringStroke}"`)}${star(STAR.core, 10, `fill="${COLORS.red}"`)}` : star(200, 16, `fill="${COLORS.red}"`)) + `</g>`;
const svg = (inner, { rx = 0 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" rx="${rx}" fill="${COLORS.red}"/>${inner}</svg>\n`;

export const FILES = {
  "favicon.svg": svg(art({ ring: false }), { rx: 224 }),                        // tab icon: rounded, simplified (thin rings disappear at 16-32 px)
};

const SITE = path.resolve("site");
const png = (n, size, markup) => ({ n, size, markup });
const jobs = [
  png("apple-touch-icon.png", 180, svg(art())), png("icons/icon-192.png", 192, svg(art())), png("icons/icon-512.png", 512, svg(art())),
  png("icons/icon-maskable-512.png", 512, svg(art())), png("_ico32", 32, svg(art({ ring: false }), { rx: 224 })), png("_ico48", 48, svg(art({ ring: false }), { rx: 224 })),
];

async function main() {
  if (STAR_TIP > SAFE_RADIUS) throw new Error(`the star reaches ${STAR_TIP.toFixed(0)} from the centre, outside the maskable safe circle (${SAFE_RADIUS})`);
  fs.mkdirSync(path.join(SITE, "icons"), { recursive: true });
  for (const [n, s] of Object.entries(FILES)) fs.writeFileSync(path.join(SITE, n), s);
  const b = await chromium.launch(), tmp = fs.mkdtempSync(path.join(path.resolve(process.env.TMPDIR || "/tmp"), "icons-"));
  const rendered = {};
  for (const j of jobs) {
    const rounded = j.n.startsWith("_ico"), p = await b.newPage({ viewport: { width: j.size, height: j.size }, deviceScaleFactor: 1 });
    await p.setContent(`<body style="margin:0;background:transparent"><img width="${j.size}" height="${j.size}" src="data:image/svg+xml;base64,${Buffer.from(j.markup).toString("base64")}" style="display:block"></body>`);
    const raw = path.join(tmp, "raw.png"); await p.screenshot({ path: raw, omitBackground: rounded, clip: { x: 0, y: 0, width: j.size, height: j.size } }); await p.close();
    const out = rounded ? raw : path.join(tmp, "o.png");
    if (!rounded) execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, "-pix_fmt", "rgb24", "-frames:v", "1", out]);      // drop the alpha channel: an opaque RGB png
    rendered[j.n] = fs.readFileSync(out);
    if (!rounded) fs.writeFileSync(path.join(SITE, j.n), rendered[j.n]);
  }
  await b.close();
  /* favicon.ico: an ICO container holding the 32 and 48 px PNGs */
  const imgs = [[32, rendered._ico32], [48, rendered._ico48]], head = Buffer.alloc(6 + 16 * imgs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);
  let off = head.length; imgs.forEach(([s, d], i) => { const o = 6 + 16 * i; head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(d.length, o + 8); head.writeUInt32LE(off, o + 12); off += d.length; });
  fs.writeFileSync(path.join(SITE, "favicon.ico"), Buffer.concat([head, ...imgs.map(i => i[1])]));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("wrote favicon.svg, favicon.ico, apple-touch-icon.png, icons/icon-192.png, icon-512.png, icon-maskable-512.png  (star tip " + STAR_TIP.toFixed(0) + " of safe " + SAFE_RADIUS + ")");
}
if (import.meta.url === new URL(process.argv[1], "file://").href) await main();
