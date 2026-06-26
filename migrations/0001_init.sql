CREATE TABLE news (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  url           TEXT NOT NULL,
  source        TEXT NOT NULL,
  category      TEXT NOT NULL,
  published_at  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX news_category_published_at ON news (category, published_at DESC);
CREATE INDEX news_published_at          ON news (published_at DESC);
