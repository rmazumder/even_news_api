# news-api

A small Cloudflare Workers HTTP API for ingesting and serving news items.
Backed by Cloudflare D1. Push with an API key; read freely.

See [`docs/superpowers/specs/2026-06-23-news-api-design.md`](docs/superpowers/specs/2026-06-23-news-api-design.md)
for the design.

## Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/news` | API key | Insert one item or an array of items (max 100). |
| GET | `/news?category=<c>&limit=<n>&offset=<n>` | none | List news. |
| GET | `/news/:id` | none | Fetch one item. |
| GET | `/categories` | none | Categories with counts. |
| GET | `/healthz` | none | Liveness. |

## Local development

```bash
npm install
npx wrangler d1 create news_db                  # one-time; copy the id into wrangler.toml
npx wrangler d1 migrations apply news_db --local
echo 'API_KEY = "local-dev-key"' > .dev.vars
npm run dev
```

`.dev.vars` is git-ignored; it provides `env.API_KEY` to `wrangler dev` only.

## Tests

```bash
npm test                # unit + integration
npm run test:watch      # interactive
```

The integration suite spins up a Worker with a local D1 — no Cloudflare
account or network needed.

## Deploy

```bash
npx wrangler d1 create news_db                   # if not already created in prod
npx wrangler d1 migrations apply news_db --remote
npx wrangler secret put API_KEY                  # paste your real key when prompted
npm run deploy
```

## Posting news

```bash
curl -X POST https://<your-worker>.workers.dev/news \
  -H "X-API-Key: $API_KEY" \
  -H "content-type: application/json" \
  -d '[
    {
      "title": "Hello world",
      "body": "Lorem ipsum.",
      "url": "https://example.com/hello",
      "source": "Example",
      "category": "tech",
      "published_at": "2026-06-23T10:00:00Z"
    }
  ]'
```

Response:

```json
{ "created": 1, "ids": ["01J9..."] }
```

### Thumbnails (Even G2)

Items may carry an optional `thumbnail`: a base64 string of the deal image
pre-rendered for the Even G2 display — **144×144, 4-bit greyscale (16 shades),
packed 2 pixels per byte** (high nibble = left pixel, row-major). Clients can
hand the decoded bytes straight to the glasses SDK's `updateImageRawData`. The
field is omitted/`null` when an item has no image.

The Slickdeals importer (`scripts/import_slickdeals.py`) produces these from each
deal's RSS thumbnail. It needs Pillow:

```bash
pip install Pillow
```

Without Pillow the importer still runs — it just skips thumbnails.

## Package manager

Examples use `npm`. Swap in `pnpm` or `bun` freely — `package.json`
contains no lockfile-specific config.
