import { Hono } from "hono";
import { ulid } from "ulidx";
import type { Env } from "../index";
import { listQuerySchema, newsBatchInputSchema } from "../schema";
import { listNews, getNewsById, insertNews } from "../db/queries";
import { requireApiKey } from "../middleware/auth";

const app = new Hono<{ Bindings: Env }>();

app.get("/news", async (c) => {
  const q = listQuerySchema.parse({
    category: c.req.query("category") ?? undefined,
    limit: c.req.query("limit") ?? undefined,
    offset: c.req.query("offset") ?? undefined,
  });
  const result = await listNews(c.env.DB, q);
  return c.json({ items: result.items, total: result.total, limit: q.limit, offset: q.offset });
});

app.get("/news/:id", async (c) => {
  const id = c.req.param("id");
  const row = await getNewsById(c.env.DB, id);
  if (!row) {
    return c.json({ error: "not_found", message: `No news item with id ${id}` }, 404);
  }
  return c.json(row);
});

app.post("/news", requireApiKey(), async (c) => {
  const json = await c.req.json().catch(() => null);
  if (json === null) {
    return c.json({ error: "validation_error", message: "Body must be valid JSON." }, 400);
  }
  const items = newsBatchInputSchema.parse(json);
  const rows = items.map((it) => ({
    id: ulid(),
    title: it.title,
    body: it.body,
    url: it.url,
    source: it.source,
    category: it.category,
    thumbnail: it.thumbnail ?? null,
    published_at: it.published_at,
  }));
  await insertNews(c.env.DB, rows);
  return c.json({ created: rows.length, ids: rows.map((r) => r.id) }, 201);
});

export default app;
