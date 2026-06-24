import { Hono } from "hono";

export type Env = {
  DB: D1Database;
  API_KEY: string;
};

const app = new Hono<{ Bindings: Env }>();

app.get("/", (c) => c.json({ name: "news-api", status: "ok" }));

export default app;
