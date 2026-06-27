export type NewsRow = {
  id: string;
  title: string;
  body: string;
  url: string;
  source: string;
  category: string;
  thumbnail: string | null;
  published_at: string;
  created_at: string;
};

export type CategoryCount = { category: string; count: number };

// ---------------------------------------------------------------------------
// insertNews
// ---------------------------------------------------------------------------
// thumbnail is optional on input (callers without an image omit it); the column
// is nullable, so we coerce a missing value to NULL at bind time.
type NewRow = Omit<NewsRow, "created_at" | "thumbnail"> & { thumbnail?: string | null };

export async function insertNews(db: D1Database, rows: NewRow[]): Promise<void> {
  if (rows.length === 0) return;
  const stmt = db.prepare(
    `INSERT INTO news (id, title, body, url, source, category, thumbnail, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const batch = rows.map((r) =>
    stmt.bind(r.id, r.title, r.body, r.url, r.source, r.category, r.thumbnail ?? null, r.published_at),
  );
  await db.batch(batch);
}

// ---------------------------------------------------------------------------
// getNewsById
// ---------------------------------------------------------------------------
export async function getNewsById(db: D1Database, id: string): Promise<NewsRow | null> {
  const row = await db
    .prepare(
      "SELECT id, title, body, url, source, category, thumbnail, published_at, created_at FROM news WHERE id = ?",
    )
    .bind(id)
    .first<NewsRow>();
  return row ?? null;
}

// ---------------------------------------------------------------------------
// listNews
// ---------------------------------------------------------------------------
export type ListInput = { category?: string; limit: number; offset: number };
export type ListResult = { items: NewsRow[]; total: number };

export async function listNews(db: D1Database, q: ListInput): Promise<ListResult> {
  const where = q.category ? "WHERE category = ?" : "";
  const itemsBindings = q.category ? [q.category, q.limit, q.offset] : [q.limit, q.offset];
  const totalBindings = q.category ? [q.category] : [];

  const itemsStmt = db
    .prepare(
      `SELECT id, title, body, url, source, category, thumbnail, published_at, created_at
       FROM news ${where}
       ORDER BY published_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(...itemsBindings);

  const totalStmt = db
    .prepare(`SELECT COUNT(*) AS n FROM news ${where}`)
    .bind(...totalBindings);

  const batchRes = await db.batch<NewsRow | { n: number }>([itemsStmt, totalStmt]);
  const itemsRes = batchRes[0]!;
  const totalRes = batchRes[1]!;
  return {
    items: (itemsRes.results ?? []) as NewsRow[],
    total: ((totalRes.results?.[0] as { n: number } | undefined)?.n) ?? 0,
  };
}

// ---------------------------------------------------------------------------
// getCategoryCounts
// ---------------------------------------------------------------------------
export async function getCategoryCounts(db: D1Database): Promise<CategoryCount[]> {
  const res = await db
    .prepare(
      `SELECT category, COUNT(*) AS count
       FROM news
       GROUP BY category
       ORDER BY count DESC, category ASC`,
    )
    .all<CategoryCount>();
  return res.results ?? [];
}
