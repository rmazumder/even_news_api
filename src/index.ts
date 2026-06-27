import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import health from "./routes/health";
import news from "./routes/news";
import categories from "./routes/categories";

export type Env = {
  DB: D1Database;
  API_KEY: string;
};

const app = new Hono<{ Bindings: Env }>();

// Allow browser/WebView clients (e.g. the Even G2 glasses app) to read the
// feed cross-origin. Registered before routes so the OPTIONS preflight is
// answered here without hitting per-route auth.
app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "X-API-Key", "Authorization"],
    maxAge: 86400,
  }),
);

app.route("/", health);
app.route("/", news);
app.route("/", categories);

app.notFound((c) =>
  c.json({ error: "not_found", message: `No route for ${c.req.method} ${c.req.path}` }, 404),
);

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  if (err instanceof ZodError) {
    return c.json(
      { error: "validation_error", message: "Request failed validation.", details: err.issues },
      400,
    );
  }
  console.error("unhandled error", err);
  return c.json({ error: "internal_error", message: "Something went wrong." }, 500);
});

export default app;
