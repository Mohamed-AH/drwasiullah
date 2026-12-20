/* After a build: every script that a page loads, and every module those scripts import, must exist in dist/ (a missing module breaks the whole site silently).
     node scripts/build.mjs && node tests/dist_imports_check.mjs [dist] */
import fs from "node:fs";
import path from "node:path";
const DIST = path.resolve(process.argv[2] || "dist");
let bad = 0, files = 0;
const EXTERNAL = "/rebroadcast/", external = new Set();         // the 24-hour channel player is served outside this repository (see docs/rebroadcast.md): not in dist/, so not checked here
const need = (from, spec) => {
  const f = spec.startsWith("/") ? path.join(DIST, spec) : path.resolve(path.dirname(from), spec);
  files++; if (!fs.existsSync(f)) { bad++; console.log(`FAIL ${path.relative(DIST, from)} imports ${spec} -> missing`); return null; }
  return f;
};
const seen = new Set();
const walk = f => {
  if (seen.has(f)) return; seen.add(f);
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/(?:^|[\s;}])(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|(?:^|[\s;])import\s*["']([^"']+)["']/gm)) { const spec = m[1] || m[2]; if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/")) { const t = need(f, spec); if (t && t.endsWith(".js")) walk(t); } }
};
for (const page of ["index.html", "article/fatwa-rijal-al-fajr/index.html", "en/article/fatwa-rijal-al-fajr/index.html", "404.html"]) {
  const f = path.join(DIST, page); if (!fs.existsSync(f)) continue;
  const html = fs.readFileSync(f, "utf8");
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) { if (m[1].startsWith(EXTERNAL)) { external.add(m[1]); continue; } const t = need(f, m[1]); if (t) walk(t); }
  for (const m of html.matchAll(/<link[^>]*\shref="(\/[^"]+\.(?:css|woff2))"/g)) need(f, m[1]);
}
console.log(bad ? `${bad} FAILED` : `all module imports resolve (${files} references checked, ${seen.size} scripts; served elsewhere and not checked: ${[...external].join(", ") || "none"})`);
process.exit(bad ? 1 : 0);
