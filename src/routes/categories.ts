import { Hono } from "hono";
import type { Env } from "../index";
import { getCategoryCounts } from "../db/queries";

const app = new Hono<{ Bindings: Env }>();

app.get("/categories", async (c) => {
  const counts = await getCategoryCounts(c.env.DB);
  return c.json(counts);
});

export default app;
