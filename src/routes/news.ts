import { Hono } from "hono";
import type { Env } from "../index";
import { listQuerySchema } from "../schema";
import { listNews, getNewsById } from "../db/queries";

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

export default app;
