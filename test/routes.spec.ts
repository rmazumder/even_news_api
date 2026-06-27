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
      thumbnail TEXT,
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

describe("CORS", () => {
  it("answers the OPTIONS preflight with permissive headers (no auth)", async () => {
    const res = await SELF.fetch("https://x/news", {
      method: "OPTIONS",
      headers: {
        Origin: "https://glasses.local",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-api-key",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
      "x-api-key",
    );
  });

  it("includes Access-Control-Allow-Origin on GET /news", async () => {
    const res = await SELF.fetch("https://x/news", {
      headers: { Origin: "https://glasses.local" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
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

const KEY = "test-secret"; // matches vitest.config.ts bindings.API_KEY

function postNews(body: unknown, headers: Record<string, string> = {}) {
  return SELF.fetch("https://x/news", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /news", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM news").run();
  });

  const valid = {
    title: "A", body: "B", url: "https://x/a",
    source: "s", category: "Tech", published_at: "2026-06-23T10:00:00Z",
  };

  it("rejects without key", async () => {
    const res = await postNews(valid);
    expect(res.status).toBe(401);
  });

  it("rejects with wrong key", async () => {
    const res = await postNews(valid, { Authorization: "Bearer wrong" });
    expect(res.status).toBe(401);
  });

  it("inserts a single object with correct key (Bearer)", async () => {
    const res = await postNews(valid, { Authorization: `Bearer ${KEY}` });
    expect(res.status).toBe(201);
    const body = await res.json<any>();
    expect(body.created).toBe(1);
    expect(body.ids.length).toBe(1);

    const get = await SELF.fetch(`https://x/news/${body.ids[0]}`);
    const row = await get.json<any>();
    expect(row.title).toBe("A");
    expect(row.category).toBe("tech"); // normalized
    expect(row.thumbnail).toBeNull(); // omitted on input -> null
  });

  it("round-trips a base64 thumbnail and rejects non-base64", async () => {
    const thumbnail = "EjRWeBI0Vng="; // packed 4-bit pixel bytes, base64
    const res = await postNews({ ...valid, thumbnail }, { Authorization: `Bearer ${KEY}` });
    expect(res.status).toBe(201);
    const { ids } = await res.json<any>();

    const row = await (await SELF.fetch(`https://x/news/${ids[0]}`)).json<any>();
    expect(row.thumbnail).toBe(thumbnail);

    const bad = await postNews(
      { ...valid, thumbnail: "not base64!!" },
      { Authorization: `Bearer ${KEY}` },
    );
    expect(bad.status).toBe(400);
  });

  it("inserts an array with correct key (X-API-Key)", async () => {
    const res = await postNews([valid, valid, valid], { "X-API-Key": KEY });
    expect(res.status).toBe(201);
    const body = await res.json<any>();
    expect(body.created).toBe(3);
    expect(body.ids.length).toBe(3);
  });

  it("returns 400 on missing fields", async () => {
    const res = await postNews({ title: "x" }, { Authorization: `Bearer ${KEY}` });
    expect(res.status).toBe(400);
    const body = await res.json<any>();
    expect(body.error).toBe("validation_error");
    expect(body.details).toBeDefined();
  });

  it("returns 400 on >100-item array", async () => {
    const big = Array.from({ length: 101 }, () => valid);
    const res = await postNews(big, { Authorization: `Bearer ${KEY}` });
    expect(res.status).toBe(400);
  });
});

describe("GET /categories", () => {
  it("returns counts sorted by count desc then name asc", async () => {
    await env.DB.prepare("DELETE FROM news").run();
    await insertNews(env.DB, [
      { id: "01J9000000000000000000D", title: "x", body: "x", url: "https://x", source: "s", category: "tech",   published_at: "2026-06-23T10:00:00Z" },
      { id: "01J9000000000000000000E", title: "x", body: "x", url: "https://x", source: "s", category: "tech",   published_at: "2026-06-23T10:00:00Z" },
      { id: "01J9000000000000000000F", title: "x", body: "x", url: "https://x", source: "s", category: "sports", published_at: "2026-06-23T10:00:00Z" },
    ]);
    const res = await SELF.fetch("https://x/categories");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { category: "tech",   count: 2 },
      { category: "sports", count: 1 },
    ]);
  });
});
