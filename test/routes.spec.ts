import { describe, it, expect } from "vitest";
import { SELF } from "cloudflare:test";

describe("GET /healthz", () => {
  it("returns ok without touching D1", async () => {
    const res = await SELF.fetch("https://x/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("unknown routes", () => {
  it("returns a uniform 404 envelope", async () => {
    const res = await SELF.fetch("https://x/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "not_found",
      message: expect.stringContaining("No route"),
    });
  });
});
