import { Hono } from "hono";
import type { Env } from "../index";
import { listQuerySchema } from "../schema";
import { listNews } from "../db/queries";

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

export default app;
