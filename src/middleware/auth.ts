export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

import type { MiddlewareHandler } from "hono";

type Env = { Bindings: { API_KEY: string } };

export function requireApiKey(): MiddlewareHandler<Env> {
  return async (c, next) => {
    const expected = c.env.API_KEY;
    if (!expected) {
      return c.json({ error: "unauthorized", message: "Server is not configured with an API key." }, 401);
    }
    const provided = extractKey(c.req.raw);
    if (!provided) {
      return c.json({ error: "unauthorized", message: "Missing API key." }, 401);
    }
    const enc = new TextEncoder();
    if (!timingSafeEqual(enc.encode(provided), enc.encode(expected))) {
      return c.json({ error: "unauthorized", message: "Invalid API key." }, 401);
    }
    await next();
  };
}

function extractKey(req: Request): string | null {
  const xKey = req.headers.get("X-API-Key");
  if (xKey) return xKey;
  const auth = req.headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice("Bearer ".length);
  return null;
}
