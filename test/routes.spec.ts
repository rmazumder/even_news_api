import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { env, applyD1Migrations, SELF } from "cloudflare:test";
import { insertNews } from "../src/db/queries";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    DB: D1Database;
    API_KEY: string;
  }
}

beforeAll(async () => {
  const queries = [
    `CREATE TABLE IF NOT EXISTS news (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      url TEXT NOT NULL,
      source TEXT NOT NULL,
      category TEXT NOT NULL,
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE INDEX IF NOT EXISTS news_category_published_at ON news (category, published_at DESC);`,
    `CREATE INDEX IF NOT EXISTS news_published_at ON news (published_at DESC);`,
  ];
  await applyD1Migrations(env.DB, [{ name: "0001_init", queries }]);
});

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

async function seed() {
  await env.DB.prepare("DELETE FROM news").run();
  await insertNews(env.DB, [
    { id: "01J9000000000000000000A", title: "T1", body: "B", url: "https://x/1", source: "s", category: "tech",   published_at: "2026-06-23T10:00:00Z" },
    { id: "01J9000000000000000000B", title: "T2", body: "B", url: "https://x/2", source: "s", category: "tech",   published_at: "2026-06-23T11:00:00Z" },
    { id: "01J9000000000000000000C", title: "T3", body: "B", url: "https://x/3", source: "s", category: "sports", published_at: "2026-06-23T10:30:00Z" },
  ]);
}

describe("GET /news", () => {
  beforeEach(async () => {
    await seed();
  });

  it("returns all items with total when no filter", async () => {
    const res = await SELF.fetch("https://x/news");
    expect(res.status).toBe(200);
    const body = await res.json<any>();
    expect(body.total).toBe(3);
    expect(body.items.length).toBe(3);
    expect(body.limit).toBe(20);
    expect(body.offset).toBe(0);
  });

  it("filters by category (case- and whitespace-insensitive)", async () => {
    const res = await SELF.fetch("https://x/news?category=%20TECH%20");
    const body = await res.json<any>();
    expect(body.total).toBe(2);
    expect(body.items.every((r: any) => r.category === "tech")).toBe(true);
  });

  it("honors limit and offset", async () => {
    const res = await SELF.fetch("https://x/news?category=tech&limit=1&offset=1");
    const body = await res.json<any>();
    expect(body.items.length).toBe(1);
    expect(body.items[0].id).toBe("01J9000000000000000000A"); // 2nd-newest in tech
    expect(body.total).toBe(2);
  });

  it("returns 400 on bad query params", async () => {
    const res = await SELF.fetch("https://x/news?limit=999");
    expect(res.status).toBe(400);
    const body = await res.json<any>();
    expect(body.error).toBe("validation_error");
  });
});

describe("GET /news/:id", () => {
  beforeEach(async () => {
    await seed();
  });

  it("returns the item when it exists", async () => {
    const res = await SELF.fetch("https://x/news/01J9000000000000000000A");
    expect(res.status).toBe(200);
    const body = await res.json<any>();
    expect(body.id).toBe("01J9000000000000000000A");
    expect(body.title).toBe("T1");
  });

  it("returns 404 with envelope when missing", async () => {
    const res = await SELF.fetch("https://x/news/01J9000000000000000000Z");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", message: expect.any(String) });
  });
});
