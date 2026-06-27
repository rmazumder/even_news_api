import { z } from "zod";

export function normalizeCategory(input: string): string {
  return input.trim().toLowerCase();
}

export const newsItemInputSchema = z.object({
  title: z.string().min(1).max(500),
  body: z.string().min(1).max(50_000),
  url: z.string().url(),
  source: z.string().min(1).max(200),
  category: z.string().min(1).max(50).transform(normalizeCategory),
  // Pre-rendered Even G2 thumbnail: base64 of raw 4-bit packed greyscale pixels
  // (2 px/byte, row-major). The importer produces this; clients send the display
  // bytes straight to `updateImageRawData`. Optional — not every item has an image.
  thumbnail: z
    .string()
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "thumbnail must be base64")
    .max(60_000)
    .optional(),
  published_at: z.string().datetime({ offset: true }),
});

export type NewsItemInput = z.infer<typeof newsItemInputSchema>;

export const newsBatchInputSchema = z
  .union([newsItemInputSchema, z.array(newsItemInputSchema).min(1).max(100)])
  .transform((v) => (Array.isArray(v) ? v : [v]));

export type NewsBatchInput = z.infer<typeof newsBatchInputSchema>;

export const listQuerySchema = z.object({
  category: z.string().min(1).max(50).transform(normalizeCategory).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListQuery = z.infer<typeof listQuerySchema>;
