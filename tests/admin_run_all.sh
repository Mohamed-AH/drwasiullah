#!/usr/bin/env bash
# Runs every admin test against a throw-away local database and dev server (no Cloudflare account needed).
# Needs: node 22, npx (wrangler is fetched), ffmpeg (makes the audio fixtures), Playwright + Chromium resolvable from the repo (see CLAUDE.md).
set -euo pipefail
cd "$(dirname "$0")/.."
P=$(mktemp -d); A=$P/audio; mkdir -p "$A"; PORT=${PORT:-8791}; W="-c admin/wrangler.jsonc --local --persist-to $P"
node --no-warnings tests/admin_auth.mjs | grep -E "FAIL|passed|!!"
# seed from the data files WITHOUT the portal-written home layout / articles (the live repo has the owner's real ones, and the tests start from the default layout)
mkdir -p "$P/seedsite"; cp site/catalogue.json "$P/seedsite/"; cp -r site/data "$P/seedsite/data"; rm -f "$P/seedsite/data/home.json" "$P/seedsite/data/articles.json"
node --no-warnings scripts/db.mjs seed --site "$P/seedsite" --out "$P/seed.sql" >/dev/null
npx --yes wrangler@4 d1 migrations apply drwasiullah $W >/dev/null 2>&1
npx wrangler@4 d1 execute drwasiullah $W --file "$P/seed.sql" >/dev/null 2>&1
npx wrangler@4 d1 execute drwasiullah $W --command "insert into users(email,role) values ('boss@example.com','admin'),('ed@example.com','editor'),('off@example.com','editor')" >/dev/null 2>&1
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=300:duration=90"  -ac 1 -b:a 48k "$A/small.mp3"
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=500:duration=3600" -ac 1 -b:a 48k "$A/big.mp3"
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=700:duration=30"  -ac 1 -b:a 48k "$A/t3.mp3"
head -c 3000 /dev/urandom > "$A/fake.mp3"
setsid npx wrangler@4 dev $W --port "$PORT" --var ENV:dev --var GH_API_BASE:http://localhost:8795 --var GH_DISPATCH_TOKEN:testtoken --var YT_BASE:http://localhost:8796 --var YT_API_BASE:http://localhost:8796 --var YOUTUBE_API_KEY:testkey > "$P/dev.log" 2>&1 &
PID=$!; trap 'kill -- -$PID 2>/dev/null || true' EXIT
for i in $(seq 1 40); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 1; done
BASE=http://localhost:$PORT node tests/admin_http.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT AUDIO_DIR=$A node tests/admin_upload.mjs | grep -E "FAIL|passed|!!"
VIDEO_ID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("site/catalogue.json","utf8")).lessons[0].id)')
BASE=http://localhost:$PORT AUDIO_DIR=$A VIDEO_ID=$VIDEO_ID node tests/admin_edit.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT node tests/admin_order.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT node tests/admin_live.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT node tests/admin_home.mjs | grep -E "FAIL|passed|!!"
# the analytics dashboard: known counters relative to today (Makkah time), see tests/admin_analytics.mjs
D="date('now','+3 hours'"
npx wrangler@4 d1 execute drwasiullah $W --command "delete from stats_daily; insert into stats_daily(day,lesson_id,event,n) values
 ($D),'tadrib-0001','play',5),($D),'tadrib-0001','download',2),($D,'-1 days'),'tadrib-0001','play',3),($D,'-1 days'),'tadrib-0002','play',7),($D,'-3 days'),'$VIDEO_ID','watch',4),($D,'-10 days'),'tadrib-0001','play',2),
 ($D,'-20 days'),'tadrib-0002','download',6),($D,'-20 days'),'tadrib-0002','play',1),($D,'-45 days'),'tadrib-0001','play',10),($D,'-200 days'),'tadrib-0002','play',2),($D,'-700 days'),'tadrib-0001','play',1)" >/dev/null 2>&1
# article counters (table article_stats), relative to today (Makkah time); see tests/admin_analytics.mjs
npx wrangler@4 d1 execute drwasiullah $W --command "delete from article_stats; insert into article_stats(day,article_id,lang,event,n) values
 ($D),'art-test-a','ar','read',6),($D),'art-test-a','ar','share_whatsapp',2),($D),'art-test-a','ar','copy',1),($D),'art-test-a','en','read',3),($D),'art-test-a','en','share_x',1),
 ($D,'-1 days'),'art-test-a','ar','read',2),($D,'-1 days'),'art-test-a','ar','print',1),($D,'-1 days'),'art-test-b','ar','read',1),($D,'-40 days'),'art-test-a','ar','read',10),
 ($D),'art-test-a','ar','view',20),($D),'art-test-a','en','view',8),($D,'-1 days'),'art-test-a','ar','view',5),($D,'-1 days'),'art-test-b','ar','view',3),($D,'-40 days'),'art-test-a','ar','view',30)" >/dev/null 2>&1
BASE=http://localhost:$PORT VIDEO_ID=$VIDEO_ID node --no-warnings tests/admin_analytics.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT SHOT=${SHOT:-} node tests/admin_analytics_axe.mjs | grep -E "FAIL|ok  |FAILED"
# reports: fixtures (an undated lesson, a duplicate number, a draft, a formula-looking title, an empty series), see tests/reports_fixtures.sql
npx wrangler@4 d1 execute drwasiullah $W --file tests/reports_fixtures.sql >/dev/null 2>&1
BASE=http://localhost:$PORT node tests/admin_reports.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT SHOT=${SHOT:-} SHOTNAME=reports PAGES="/reports,/reports/summary,/reports/quality,/reports/quality?series=tadrib,/reports/series?id=tadrib&all=1,/reports/series?id=muslim" node tests/admin_analytics_axe.mjs | grep -E "FAIL|ok  |FAILED"


# the chain steps below overwrite these tracked data files temporarily: keep copies and put them back on exit
KEEP=$(mktemp -d); for f in overrides order schedule home library articles; do [ -f "site/data/$f.json" ] && cp "site/data/$f.json" "$KEEP/$f.json"; done
restore() { for f in overrides order schedule home library articles; do if [ -f "$KEEP/$f.json" ]; then cp "$KEEP/$f.json" "site/data/$f.json"; else rm -f "site/data/$f.json"; fi; done; kill -- -$PID 2>/dev/null || true; }
trap restore EXIT
# --- chain: patches saved in the portal -> overrides.json (Publish) -> build; and the daily mirror must leave the patches alone ---
DB=$(ls "$P"/v3/d1/miniflare-D1DatabaseObject/*.sqlite | head -1)
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/overrides.json
node -e '
const o = JSON.parse(require("fs").readFileSync(process.argv[1] + "/pub/data/overrides.json", "utf8"));
const v = process.argv[2], l = o.lessons[v], s = o.series.muslim;
const ok = l && l.title === "عنوان مصحح نهائي" && l.n === 5 && l.hd === "1440-6-5" && /^\d{4}-\d{2}-\d{2}$/.test(l.date) && !("hidden" in l) && s && s.title === "شرح صحيح مسلم (مصحح)" && s.description === "وصف جديد";
console.log(ok ? "ok   overrides.json exported from the portal edits" : "FAIL overrides.json: " + JSON.stringify(o)); process.exit(ok ? 0 : 1)' "$P" "$VIDEO_ID"
cp "$P/pub/data/overrides.json" site/data/overrides.json
node scripts/build.mjs | tail -1
node -e '
const c = JSON.parse(require("fs").readFileSync("dist/catalogue.json", "utf8")), v = process.argv[1];
const l = c.lessons.find(x => x.id === v), m = c.series.find(x => x.id === "muslim");
const ok = l && l.title === "عنوان مصحح نهائي" && l.n === 5 && m && m.title === "شرح صحيح مسلم (مصحح)";
console.log(ok ? "ok   the built site shows the patched YouTube lesson and series" : "FAIL build: " + JSON.stringify([l, m])); process.exit(ok ? 0 : 1)' "$VIDEO_ID"
grep -q "عنوان مصحح نهائي" "dist/lesson/$VIDEO_ID/index.html" && echo "ok   the pre-rendered lesson page carries the patched title" || { echo "FAIL pre-rendered page"; exit 1; }
cp "$KEEP/overrides.json" site/data/overrides.json 2>/dev/null || rm -f site/data/overrides.json
node --no-warnings scripts/db.mjs mirror-catalogue --out "$P/mirror.sql"
npx wrangler@4 d1 execute drwasiullah $W --file "$P/mirror.sql" >/dev/null 2>&1
CNT=$(npx wrangler@4 d1 execute drwasiullah $W --json --command "select (select count(*) from lessons where origin='catalogue') l, (select count(*) from series where origin='catalogue') s, (select count(*) from overrides) o" 2>/dev/null)
node -e '
const r = JSON.parse(process.argv[1])[0].results[0], want = JSON.parse(require("fs").readFileSync("site/catalogue.json", "utf8"));
const ok = r.l === want.lessons.length && r.s === want.series.length && r.o === 2;
console.log(ok ? `ok   daily mirror re-seeded ${r.l} YouTube lessons / ${r.s} series and left the 2 patches alone` : "FAIL mirror: " + process.argv[1]); process.exit(ok ? 0 : 1)' "$CNT"

# --- chain: the saved order of `tadrib` (left by admin_order.mjs) -> order.json (Publish) -> build: the series page and the player follow it ---
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/order.json
cp "$P/pub/data/order.json" site/data/order.json
node scripts/build.mjs | tail -1
node -e '
const fs = require("fs"), o = JSON.parse(fs.readFileSync(process.argv[1] + "/pub/data/order.json", "utf8"));
const t = o.tadrib; const first = fs.readFileSync("dist/lesson/" + t[0] + "/index.html", "utf8");
const page = fs.readFileSync("dist/series/tadrib/index.html", "utf8");
const ok = t && t.length === 110 && t[0] === "tadrib-0002" && !/rel="prev"/.test(first) && /rel="next"/.test(first) && page.indexOf("/lesson/tadrib-0002/") < page.indexOf("/lesson/tadrib-0001/") && !o.muslim;
console.log(ok ? "ok   saved order -> order.json -> built site (series page and previous/next follow it; the reset series is not listed)" : "FAIL order chain: " + JSON.stringify(t && t.slice(0, 4))); process.exit(ok ? 0 : 1)' "$P"
cp "$KEEP/order.json" site/data/order.json 2>/dev/null || rm -f site/data/order.json

# --- chain: schedule edits made in the portal -> schedule.json (Publish) -> the pre-rendered /schedule/ page ---
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/schedule.json
cp "$P/pub/data/schedule.json" site/data/schedule.json
node scripts/build.mjs | tail -1
grep -q "ملاحظة جديدة" dist/schedule/index.html && grep -q "حضور" dist/schedule/index.html && echo "ok   schedule edits -> schedule.json -> built /schedule/ page (note and live button)" || { echo "FAIL schedule chain"; exit 1; }
node -e '
const o = JSON.parse(require("fs").readFileSync(process.argv[1] + "/pub/data/schedule.json", "utf8"));
const ok = o.slots.every(s => /^[a-z0-9-]{1,20}$/.test(s.id)) && new Set(o.slots.map(s => s.id)).size === o.slots.length && o.note === "ملاحظة جديدة" && o.live && o.live.url === "https://mixlr.com/wahatualsunnah";
console.log(ok ? "ok   exported schedule: every slot has a unique id, note and live button saved" : "FAIL schedule doc: " + JSON.stringify(o).slice(0, 300)); process.exit(ok ? 0 : 1)' "$P"
cp "$KEEP/schedule.json" site/data/schedule.json 2>/dev/null || true

# --- chain: the home layout saved in the portal -> home.json (Publish) -> the pre-rendered home page and the client's data file ---
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/home.json
cp "$P/pub/data/home.json" site/data/home.json
node scripts/build.mjs | tail -1
node -e '
const fs = require("fs"), o = JSON.parse(fs.readFileSync(process.argv[1] + "/pub/data/home.json", "utf8")), h = fs.readFileSync("dist/index.html", "utf8");
const at = s => h.indexOf(s), cards = (h.match(/<article class="card/g) || []).length;
const ok = o.blocks.map(b => b.id).join() === "featured,article,latest,schedule,about,sections,shelf,news" && o.blocks[7].on === false && o.blocks[1].on === false && o.blocks[0].on === true && !!o.blocks[0].series && h.includes("class=\"feat\"") && !h.includes("id=\"live-news\"")
  && at("أحدث المواد") > 0 && at("أحدث المواد") < at("جدول الدروس الأسبوعي") && at("رفّ مختار") > at("الأقسام") && !h.includes("خزانة الكتب</h2>")
  && h.includes("id=\"live-banner\" aria-live=\"polite\" data-home") && fs.existsSync("dist/data/home.json") && (h.match(/<a class="spine/g) || []).length === 5;
console.log(ok ? "ok   home layout -> home.json -> built home page (order, hidden block, custom heading, sizes) and shipped for the client" : "FAIL home chain: " + JSON.stringify(o).slice(0, 400) + " cards=" + cards); process.exit(ok ? 0 : 1)' "$P"
cp "$KEEP/home.json" site/data/home.json 2>/dev/null || rm -f site/data/home.json

# --- chain: the reports' totals must equal what the SITE would show after Publish (same rules as scripts/make_report.mjs) ---
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/library.json,data/makkah.json,data/haram.json,data/overrides.json,data/order.json >/dev/null
BASE=http://localhost:$PORT node tests/reports_chain.mjs "$P/pub" | grep -E "FAIL|ok  "

# --- «إضافة من يوتيوب» (runs last: it leaves a new series behind) and the chain: portal -> library.json (Publish) -> the built series page honours keepTitle / related / pin ---
BASE=http://localhost:$PORT node tests/admin_youtube.mjs | grep -E "FAIL|passed|!!"
BASE=http://localhost:$PORT node tests/admin_articles.mjs | grep -E "FAIL|passed|!!"
npx wrangler@4 d1 execute drwasiullah $W --command "delete from lessons where id like 'rpt-%'; delete from series where id like 'rpt-%'" >/dev/null 2>&1   # the reports fixtures have no audio file: they cannot be built into a site
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/library.json >/dev/null
cp "$P/pub/data/library.json" site/data/library.json
node scripts/build.mjs | tail -1
node -e '
const fs = require("fs"), lib = JSON.parse(fs.readFileSync("site/data/library.json", "utf8")), s = lib.series.find(x => x.id === "tawheed-test"), ls = lib.lessons.filter(l => l.series === "tawheed-test");
const page = fs.readFileSync("dist/series/tawheed-test/index.html", "utf8"), lesson = fs.readFileSync("dist/lesson/" + ls[0].id + "/index.html", "utf8"), tad = fs.readFileSync("dist/series/tadrib/index.html", "utf8");
const ok = s && s.keepTitle === true && s.pin === true && s.related.join() === "tadrib" && ls.length === 5 && ls.every(l => l.kind === "video" && /^\d{4}-\d{2}-\d{2}$/.test(l.date) && l.duration === 3720)
  && page.includes("باب فضل التوحيد") && !page.includes("المجلس الأول —") && /class="related"[^>]*>[^<]*<a href="\/series\/tadrib\/"/.test(page) && /class="related"[^>]*>[^<]*<a href="\/series\/tawheed-test\/"/.test(tad) && lesson.includes("المجلس");
console.log(ok ? "ok   YouTube add -> library.json -> built site: topic titles kept, numbers, Hijri dates, \"see also\" from both sides" : "FAIL youtube chain: " + JSON.stringify(s) + " " + ls.length); process.exit(ok ? 0 : 1)'

# --- chain: articles saved in the portal -> articles.json (Publish: published only, no `status`) -> built article page, list page and home card; the draft never leaves the database ---
node --no-warnings scripts/db.mjs export --db "$DB" --out "$P/pub" --only data/articles.json,data/home.json >/dev/null
cp "$P/pub/data/articles.json" site/data/articles.json; cp "$P/pub/data/home.json" site/data/home.json
node scripts/build.mjs | tail -1
node -e '
const fs = require("fs"), o = JSON.parse(fs.readFileSync(process.argv[1] + "/pub/data/articles.json", "utf8")), all = JSON.parse(fs.readFileSync("site/data/articles.json", "utf8"));
const a = o.articles[0], page = fs.readFileSync("dist/article/fatwa-test-one/index.html", "utf8"), home = fs.readFileSync("dist/index.html", "utf8"), list = fs.readFileSync("dist/articles/index.html", "utf8");
const ok = o.articles.length === 1 && a.id === "fatwa-test-one" && !("status" in a) && a.hd === "1448-6-12" && /^20\d\d-\d\d-\d\d$/.test(a.date) && a.desc === "وصف للبحث والمشاركة" && a.phrases.join("|") === "حكم كذا|رأي الشيخ في كذا" && a.related.join() === "tadrib"
  && a.translations && a.translations.en.title.startsWith("Fatwa of the Shaykh") && !("status" in a.translations.en) && !("reviewed" in a.translations.en) && a.translations.en.body.includes("A hadith line")
  && fs.existsSync("dist/en/article/fatwa-test-one/index.html") && fs.readFileSync("dist/en/article/fatwa-test-one/index.html", "utf8").includes("hreflang=\"ar\" href=\"https://drwasiullah.com/article/fatwa-test-one/\"") && fs.readFileSync("dist/en/article/fatwa-test-one/index.html", "utf8").includes("art-en.js") && !fs.readFileSync("dist/en/article/fatwa-test-one/index.html", "utf8").includes("/js/app.js")
  && fs.readFileSync("dist/sitemap.xml", "utf8").includes("/en/article/fatwa-test-one/") && fs.existsSync("dist/og/article/fatwa-test-one-en.png") && fs.existsSync("dist/art-en.css") && page.includes("Read in English")
  && fs.existsSync("dist/og/article/fatwa-test-one.png") && page.includes("og:image\" content=\"https://drwasiullah.com/og/article/fatwa-test-one.png") && page.includes("\"datePublished\":\"" + a.date + "\"") && page.includes("wa.me") && page.includes("art-more") && page.includes("وصف للبحث والمشاركة") && !fs.existsSync("dist/article/draft-one/index.html") && !JSON.stringify(o).includes("مسودة")
  && page.includes("art-quote") && page.includes("art-srcline") && page.includes("عنوان معدّل") && list.includes("/article/fatwa-test-one/") && !list.includes("draft-one") && home.includes("feat-art") && home.includes("/article/fatwa-test-one/") && fs.existsSync("dist/data/articles.json");
console.log(ok ? "ok   articles -> articles.json (published only) -> built article page, list page and home card" : "FAIL articles chain: " + JSON.stringify(o).slice(0, 300)); process.exit(ok ? 0 : 1)' "$P"
rm -f site/data/articles.json
