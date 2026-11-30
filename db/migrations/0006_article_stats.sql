-- Anonymous article counters: one row per Makkah day, article, language (ar / en page) and kind of event; nothing about the visitor is stored.
-- Written by the public Worker (POST /api/aevent: only articles that exist in /data/articles.json are counted), read by the admin portal's «الإحصاءات». Never exported to git.
CREATE TABLE IF NOT EXISTS article_stats (
  day        TEXT NOT NULL,                          -- Makkah calendar day, YYYY-MM-DD
  article_id TEXT NOT NULL,
  lang       TEXT NOT NULL CHECK (lang IN ('ar','en')),
  event      TEXT NOT NULL CHECK (event IN ('read','copy','print','share_native','share_whatsapp','share_telegram','share_x','share_facebook')),
  n          INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, article_id, lang, event)
) WITHOUT ROWID;
