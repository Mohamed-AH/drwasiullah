-- Article page views: one more kind of event («view» = the page was opened) beside read / copy / print / share_*.
-- SQLite cannot change a CHECK constraint in place, so the table is rebuilt; every existing row is kept.
CREATE TABLE article_stats_new (
  day        TEXT NOT NULL,                          -- Makkah calendar day, YYYY-MM-DD
  article_id TEXT NOT NULL,
  lang       TEXT NOT NULL CHECK (lang IN ('ar','en')),
  event      TEXT NOT NULL CHECK (event IN ('view','read','copy','print','share_native','share_whatsapp','share_telegram','share_x','share_facebook')),
  n          INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, article_id, lang, event)
) WITHOUT ROWID;
INSERT INTO article_stats_new (day, article_id, lang, event, n) SELECT day, article_id, lang, event, n FROM article_stats;
DROP TABLE article_stats;
ALTER TABLE article_stats_new RENAME TO article_stats;
