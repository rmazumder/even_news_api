import { describe, it, expect, beforeAll } from "vitest";
import { env, applyD1Migrations } from "cloudflare:test";
import { insertNews, getNewsById, listNews, getCategoryCounts } from "../src/db/queries";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    DB: D1Database;
    API_KEY: string;
  }
}

// ---------------------------------------------------------------------------
// Schema setup – inline SQL (avoids ?raw resolver issues in workers pool)
// ---------------------------------------------------------------------------
const MIGRATION_SQL_QUERIES = [
  `CREATE TABLE IF NOT EXISTS news (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL,
    url          TEXT NOT NULL,
    source       TEXT NOT NULL,
    category     TEXT NOT NULL,
    thumbnail    TEXT,
    published_at TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS news_category_published_at ON news (category, published_at DESC)`,
  `CREATE INDEX IF NOT EXISTS news_published_at ON news (published_at DESC)`,
];

beforeAll(async () => {
  await applyD1Migrations(env.DB, [
    { name: "0001_init", queries: MIGRATION_SQL_QUERIES },
  ]);
});

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------
const sampleRow = {
  id: "01J9TESTID0000000000000001",
  title: "Hello",
  body: "World",
  url: "https://example.com",
  source: "Example",
  category: "tech",
  published_at: "2026-06-23T10:00:00Z",
};

function makeRow(
  i: number,
  category: string,
  published_at: string,
) {
  return {
    id: `01J9TESTID${String(i).padStart(15, "0")}`,
    title: `t${i}`,
    body: "b",
    url: `https://x/${i}`,
    source: "s",
    category,
    published_at,
  };
}

// ---------------------------------------------------------------------------
// insertNews + getNewsById
// ---------------------------------------------------------------------------
describe("insertNews + getNewsById", () => {
  beforeAll(async () => {
    await env.DB.prepare("DELETE FROM news").run();
  });

  it("round-trips a row", async () => {
    await insertNews(env.DB, [sampleRow]);
    const row = await getNewsById(env.DB, sampleRow.id);
    expect(row).toMatchObject(sampleRow);
    expect(row?.created_at).toBeTruthy();
    expect(row?.thumbnail).toBeNull(); // omitted on insert -> stored as NULL
  });

  it("persists a base64 thumbnail when provided", async () => {
    const id = "01J9TESTID0000000000000099";
    const thumbnail = "EjRWeBI0Vng=";
    await insertNews(env.DB, [{ ...sampleRow, id, thumbnail }]);
    const row = await getNewsById(env.DB, id);
    expect(row?.thumbnail).toBe(thumbnail);
  });
});

// ---------------------------------------------------------------------------
// listNews
// ---------------------------------------------------------------------------
describe("listNews", () => {
  beforeAll(async () => {
    await env.DB.prepare("DELETE FROM news").run();
    const rows = [
      makeRow(10, "tech", "2026-06-23T10:00:00Z"),
      makeRow(11, "tech", "2026-06-23T11:00:00Z"),
      makeRow(12, "tech", "2026-06-23T12:00:00Z"),
      makeRow(13, "sports", "2026-06-23T10:00:00Z"),
    ];
    await insertNews(env.DB, rows);
  });

  it("returns items + total filtered by category, newest first", async () => {
    const result = await listNews(env.DB, { category: "tech", limit: 20, offset: 0 });
    expect(result.total).toBe(3);
    expect(result.items.map((r) => r.id)).toEqual([
      "01J9TESTID000000000000012",
      "01J9TESTID000000000000011",
      "01J9TESTID000000000000010",
    ]);
  });

  it("honors limit and offset", async () => {
    const result = await listNews(env.DB, { category: "tech", limit: 1, offset: 1 });
    expect(result.total).toBe(3);
    expect(result.items.length).toBe(1);
    expect(result.items[0]!.id).toBe("01J9TESTID000000000000011");
  });

  it("returns all categories when category is omitted", async () => {
    const result = await listNews(env.DB, { limit: 20, offset: 0 });
    expect(result.total).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// getCategoryCounts
// ---------------------------------------------------------------------------
describe("getCategoryCounts", () => {
  beforeAll(async () => {
    await env.DB.prepare("DELETE FROM news").run();
    const rows = [
      makeRow(10, "tech", "2026-06-23T10:00:00Z"),
      makeRow(11, "tech", "2026-06-23T11:00:00Z"),
      makeRow(12, "tech", "2026-06-23T12:00:00Z"),
      makeRow(13, "sports", "2026-06-23T10:00:00Z"),
    ];
    await insertNews(env.DB, rows);
  });

  it("returns distinct categories ordered by count desc, then name asc", async () => {
    const result = await getCategoryCounts(env.DB);
    expect(result).toEqual([
      { category: "tech", count: 3 },
      { category: "sports", count: 1 },
    ]);
  });
});
