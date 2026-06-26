import { Hono } from "hono";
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
