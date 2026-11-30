#!/usr/bin/env bash
# Runs the usage-counter test on a throw-away local copy of the PUBLIC site + database. Needs node 22, ffmpeg, Playwright (see CLAUDE.md).
set -euo pipefail
cd "$(dirname "$0")/.."
P=$(mktemp -d); PORT=${PORT:-8788}
node --no-warnings scripts/db.mjs seed --out "$P/seed.sql" >/dev/null
npx --yes wrangler@4 d1 migrations apply drwasiullah --local --persist-to "$P" >/dev/null 2>&1
npx wrangler@4 d1 execute drwasiullah --local --persist-to "$P" --file "$P/seed.sql" >/dev/null 2>&1
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=300:duration=90" -ac 1 -b:a 48k "$P/small.mp3"
VIDEO_ID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("site/catalogue.json","utf8")).lessons[0].id)')
# the article counters need an article with an English translation in the built site: add one temporarily to site/data/articles.json (restored on exit)
cp site/data/articles.json "$P/articles.keep"
node -e 'const fs=require("fs"),f="site/data/articles.json",d=JSON.parse(fs.readFileSync(f,"utf8"));d.articles[0].translations={en:{title:"Fatwa test",q:"Question?",body:"Answer paragraph\n> quote\n[source]\nEnd"}};fs.writeFileSync(f,JSON.stringify(d,null,2))'
ART=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("site/data/articles.json","utf8")).articles[0].id)')
restore_art() { cp "$P/articles.keep" site/data/articles.json; rm -rf site/og/article/*-en.png; git checkout -q -- site/og/article 2>/dev/null || true; }
setsid npx wrangler@4 dev --local --persist-to "$P" --port "$PORT" > "$P/dev.log" 2>&1 &
PID=$!; trap 'kill -- -$PID 2>/dev/null || true; restore_art' EXIT
for i in $(seq 1 90); do curl -s -o /dev/null "http://localhost:$PORT/" && break; sleep 1; done
BASE=http://localhost:$PORT PERSIST=$P AUDIO_DIR=$P VIDEO_ID=$VIDEO_ID ARTICLE_ID=$ART node tests/analytics_check.mjs
