import { describe, it, expect } from "vitest";
import { timingSafeEqual, requireApiKey } from "../src/middleware/auth";
import { Hono } from "hono";

const enc = new TextEncoder();

describe("timingSafeEqual", () => {
  it("returns true for identical buffers", () => {
    expect(timingSafeEqual(enc.encode("abc123"), enc.encode("abc123"))).toBe(true);
  });
  it("returns false for different content of same length", () => {
    expect(timingSafeEqual(enc.encode("abc123"), enc.encode("abc124"))).toBe(false);
  });
  it("returns false for different lengths", () => {
    expect(timingSafeEqual(enc.encode("abc"), enc.encode("abc1"))).toBe(false);
  });
});

function makeApp(apiKey: string) {
  const app = new Hono<{ Bindings: { API_KEY: string } }>();
  app.use("/protected", requireApiKey());
  app.get("/protected", (c) => c.json({ ok: true }));
  return {
    fetch: (req: Request) => app.fetch(req, { API_KEY: apiKey }),
  };
}

describe("requireApiKey", () => {
  it("rejects requests with no key header", async () => {
    const res = await makeApp("secret").fetch(
      new Request("http://x/protected"),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized", message: expect.any(String) });
  });

  it("rejects wrong Bearer token", async () => {
    const res = await makeApp("secret").fetch(
      new Request("http://x/protected", { headers: { Authorization: "Bearer wrong" } }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized", message: expect.any(String) });
  });

  it("accepts correct Bearer token", async () => {
    const res = await makeApp("secret").fetch(
      new Request("http://x/protected", { headers: { Authorization: "Bearer secret" } }),
    );
    expect(res.status).toBe(200);
  });

  it("accepts correct X-API-Key header", async () => {
    const res = await makeApp("secret").fetch(
      new Request("http://x/protected", { headers: { "X-API-Key": "secret" } }),
    );
    expect(res.status).toBe(200);
  });

  it("rejects when API_KEY env binding is empty", async () => {
    const res = await makeApp("").fetch(
      new Request("http://x/protected", { headers: { "X-API-Key": "anything" } }),
    );
    expect(res.status).toBe(401);
  });
});
