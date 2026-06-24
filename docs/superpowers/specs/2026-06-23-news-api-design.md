# News API — Design

**Status:** Approved
**Date:** 2026-06-23
**Author:** Ruhul Mazumder

## 1. Purpose

A small HTTP API for ingesting and serving news items aggregated from
multiple sources. The owner pushes news via authenticated POST; anyone
can read via unauthenticated GET, filtered by category.

Deployed on Cloudflare Workers, backed by Cloudflare D1.

## 2. Scope

In scope:

- POST endpoints to push one or many news items, gated by a single
  shared API key.
- GET endpoints to list news (optionally filtered by category,
  paginated) and fetch a single item by id.
- GET endpoint to enumerate categories present in the data with
  counts.
- Health check.

Out of scope (for v1):

- Per-publisher API keys.
- Multi-category / tags.
- Update or delete endpoints.
- Full-text search.
- Rate limiting (beyond what Cloudflare provides by default).
- Webhooks / push notifications.

## 3. Tech Stack

| Concern        | Choice                                  |
| -------------- | --------------------------------------- |
| Runtime        | Cloudflare Workers                      |
| Framework      | Hono (TypeScript)                       |
| Storage        | Cloudflare D1 (managed SQLite)          |
| Validation     | Zod                                     |
| Tooling        | Wrangler (dev, migrations, deploy)      |
| Tests          | Vitest + Wrangler `unstable_dev`        |
| CI             | GitHub Actions running `vitest run`     |

Rationale: Hono is the de-facto framework for Workers (~12KB, zero
deps, first-class Workers runtime). D1 is the correct fit because the
primary access pattern is `WHERE category = ? ORDER BY published_at
DESC LIMIT ? OFFSET ?` — trivial SQL with a covering index. KV was
considered and rejected: it would require maintaining per-category
indexes manually and pagination would be awkward.

## 4. Data Model

Single table, two indexes:

```sql
CREATE TABLE news (
  id            TEXT PRIMARY KEY,         -- ULID
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  url           TEXT NOT NULL,
  source        TEXT NOT NULL,
  category      TEXT NOT NULL,            -- normalized: lowercase, trimmed
  published_at  TEXT NOT NULL,            -- ISO-8601 UTC
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX news_category_published_at ON news (category, published_at DESC);
CREATE INDEX news_published_at          ON news (published_at DESC);
```

Notes:

- `id` is a server-generated ULID. ULIDs are 26-character
  lexicographically sortable, so they double as a stable
  tie-breaker for ordering.
- `category` is stored normalized (lowercase, trimmed) so that
  `Tech`, `tech`, and ` tech ` collapse into one bucket. Free-form by
  design — no enum, no foreign key.
- All timestamps are ISO-8601 strings in UTC. SQLite stores them as
  TEXT; this is intentional for portability and readability.
- The composite index `(category, published_at DESC)` covers the
  primary list-by-category query without sorting at query time.

## 5. API

All responses are `application/json; charset=utf-8`.

### 5.1 `POST /news`

Auth: required (see §6).

Request body — accepts either a single object or an array:

```json
{
  "title": "string, 1..500 chars",
  "body": "string, 1..50_000 chars",
  "url": "valid URL",
  "source": "string, 1..200 chars",
  "category": "string, 1..50 chars (will be normalized)",
  "published_at": "ISO-8601 timestamp"
}
```

Or `[ {...}, {...}, ... ]` (max 100 items per request).

Server behavior:

- Assigns `id` (ULID) and `created_at` (`datetime('now')`) for each item.
- Normalizes `category` (lowercase + trim).
- Inserts in a single D1 batch.

Responses:

- `201 Created` — `{ "created": N, "ids": [...] }`
- `400 Bad Request` — Zod validation error.
- `401 Unauthorized` — missing or wrong API key.

### 5.2 `GET /news`

Auth: none.

Query parameters:

- `category` — optional. If present, filters to that category
  (server-side normalized to match storage).
- `limit` — optional, integer, default `20`, max `100`. Values
  outside `1..100` return `400 validation_error`.
- `offset` — optional, integer, default `0`, min `0`. Out-of-range
  returns `400 validation_error`.

Response — `200 OK`:

```json
{
  "items": [ { "id": "...", "title": "...", ... } ],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

`total` is the count for the filter applied (i.e., for the category
if one was specified, otherwise the full table count).

Items are ordered by `published_at DESC`, then `id DESC` as a stable
tie-breaker.

### 5.3 `GET /news/:id`

Auth: none.

Responses:

- `200 OK` — full news object.
- `404 Not Found` — `{ "error": "not_found" }`.

### 5.4 `GET /categories`

Auth: none.

Response — `200 OK`:

```json
[
  { "category": "tech", "count": 42 },
  { "category": "sports", "count": 17 }
]
```

Ordered by `count DESC`, then `category ASC`. Implemented as a single
`GROUP BY category` query.

### 5.5 `GET /healthz`

Auth: none. Returns `{ "ok": true }`. Does not touch D1.

## 6. Authentication

- A single secret named `API_KEY` is provisioned via
  `wrangler secret put API_KEY` and read from `env.API_KEY` at
  request time.
- Hono middleware applied only to `POST /news` reads the key from
  either header:
  - `Authorization: Bearer <key>`, or
  - `X-API-Key: <key>`.
- Comparison uses constant-time equality. The Workers runtime does
  not expose `crypto.subtle.timingSafeEqual`; instead we implement a
  hand-rolled byte-wise XOR-accumulator over equal-length buffers
  (early-return only on length mismatch, which itself is non-secret).
  Missing or mismatched key → `401 { "error": "unauthorized" }`.
- GET routes are completely unauthenticated.

## 7. Error Handling

Uniform error envelope:

```json
{
  "error": "machine_code",
  "message": "human readable description",
  "details": { ... }      // optional, e.g. Zod issue list
}
```

| Status | `error`                | When                                    |
| ------ | ---------------------- | --------------------------------------- |
| 400    | `validation_error`     | Zod parse failure on body or query.     |
| 401    | `unauthorized`         | Missing/wrong API key on a POST.        |
| 404    | `not_found`            | Unknown id or unknown route.            |
| 409    | `duplicate_id`         | ULID collision on insert (vanishingly rare; handled). |
| 500    | `internal_error`       | Anything uncaught. Logged via `console.error`. |

A single Hono `onError` handler converts thrown errors into this
envelope. Domain code throws typed errors; the handler maps them to
status codes.

## 8. Repository Layout

```
news-api/
├── src/
│   ├── index.ts           # Hono app, route mounting, onError
│   ├── routes/
│   │   ├── news.ts        # POST /news, GET /news, GET /news/:id
│   │   ├── categories.ts  # GET /categories
│   │   └── health.ts      # GET /healthz
│   ├── middleware/
│   │   └── auth.ts        # API key middleware
│   ├── db/
│   │   └── queries.ts     # All D1 SQL lives here
│   └── schema.ts          # Zod schemas + Category normalization
├── migrations/
│   └── 0001_init.sql
├── test/
│   ├── news.spec.ts
│   ├── categories.spec.ts
│   └── auth.spec.ts
├── wrangler.toml
├── package.json
├── tsconfig.json
├── .gitignore
└── README.md
```

`src/db/queries.ts` is the only file that knows about D1 specifics.
Routes call typed query functions; this keeps SQL out of route
handlers and makes both sides easy to test in isolation.

## 9. Testing Strategy

Two layers:

- **Unit (Vitest):** Zod schemas, category normalization,
  authorization header parsing. Pure functions, no Workers runtime
  needed.
- **Integration (Vitest + Wrangler `unstable_dev`):** boots an
  ephemeral Worker instance bound to a local D1 created from
  `migrations/0001_init.sql`. Each test gets a fresh DB. Covers:
  - POST happy path (single + array) and validation failure.
  - Auth: missing key, wrong key, correct key.
  - GET filtering by category, pagination boundaries (default, max,
    overflow).
  - GET single item: hit and 404.
  - Categories aggregation correctness.

CI: a single GitHub Actions workflow runs `pnpm install && pnpm test`
on PRs and pushes to `main`. (Package manager is pnpm; if you prefer
npm or bun, swap accordingly — no other code change required.)

## 10. Deployment

- `wrangler deploy` ships to Cloudflare. D1 binding (`DB`) and the
  `API_KEY` secret must already exist in the target environment.
- Migrations are applied with `wrangler d1 migrations apply news_db`
  against `--local` for dev, `--remote` for production.
- README contains the bootstrap sequence: create D1, set secret,
  apply migrations, deploy.

## 11. Open Questions / Future Work

These are explicitly deferred, not forgotten:

- Per-publisher API keys (would require a `publishers` table and key
  hashing).
- Update / delete endpoints.
- Full-text search (D1 supports FTS5; would require a virtual table).
- Rate limiting via Cloudflare's Rate Limiting bindings.
- A small admin dashboard.
