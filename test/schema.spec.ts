import { describe, it, expect } from "vitest";
import { normalizeCategory, newsItemInputSchema, newsBatchInputSchema } from "../src/schema";

describe("normalizeCategory", () => {
  it("lowercases the input", () => {
    expect(normalizeCategory("Tech")).toBe("tech");
  });
  it("trims leading and trailing whitespace", () => {
    expect(normalizeCategory("  sports  ")).toBe("sports");
  });
  it("collapses combined casing + whitespace", () => {
    expect(normalizeCategory("  WORLD ")).toBe("world");
  });
});

describe("newsItemInputSchema", () => {
  const valid = {
    title: "A title",
    body: "Body content",
    url: "https://example.com/a",
    source: "Example",
    category: "Tech",
    published_at: "2026-06-23T10:00:00Z",
  };

  it("accepts a well-formed item", () => {
    const parsed = newsItemInputSchema.parse(valid);
    expect(parsed.category).toBe("tech"); // normalized at parse time
  });

  it("rejects empty title", () => {
    expect(() => newsItemInputSchema.parse({ ...valid, title: "" })).toThrow();
  });

  it("rejects body over 50000 chars", () => {
    expect(() =>
      newsItemInputSchema.parse({ ...valid, body: "x".repeat(50_001) }),
    ).toThrow();
  });

  it("rejects invalid url", () => {
    expect(() => newsItemInputSchema.parse({ ...valid, url: "not-a-url" })).toThrow();
  });

  it("rejects invalid published_at", () => {
    expect(() => newsItemInputSchema.parse({ ...valid, published_at: "yesterday" })).toThrow();
  });
});

describe("newsBatchInputSchema", () => {
  const valid = {
    title: "t", body: "b", url: "https://example.com",
    source: "s", category: "c", published_at: "2026-06-23T10:00:00Z",
  };

  it("accepts a single object", () => {
    const parsed = newsBatchInputSchema.parse(valid);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(1);
  });

  it("accepts an array of objects", () => {
    const parsed = newsBatchInputSchema.parse([valid, valid]);
    expect(parsed.length).toBe(2);
  });

  it("rejects more than 100 items", () => {
    const big = Array.from({ length: 101 }, () => valid);
    expect(() => newsBatchInputSchema.parse(big)).toThrow();
  });

  it("rejects an empty array", () => {
    expect(() => newsBatchInputSchema.parse([])).toThrow();
  });
});
