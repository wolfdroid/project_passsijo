/**
 * Zod pieces shared by several modules.
 */
import { z } from 'zod';
import { cleanText, utf8Bytes } from './text.js';

/**
 * A positive id in the URL, for example "/accounts/1001". Converted to a number.
 * Ids larger than JavaScript's safe integer range are rejected instead of rounded.
 */
export const idParam = z
  .string()
  .regex(/^[1-9]\d{0,15}$/, 'Must be a positive whole number.')
  .transform(Number)
  .refine(Number.isSafeInteger, 'Number is too large.');

/** A positive id or quantity in a JSON body (a JSON number, never a string). */
export const safeId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/**
 * A positive money amount as the API sends it: a string with exactly two decimals, at most 13 digits
 * before the point (what NUMBER(15,2) can hold). Examples: "5000.00", "0.50". Never a JSON number,
 * so no precision is lost on the way.
 */
export const positiveMoney = z
  .string()
  .regex(/^(0|[1-9]\d{0,12})\.\d{2}$/, 'Use a string with two decimals, for example "5000.00".')
  .refine((value) => value !== '0.00', 'Must be more than zero.');

/**
 * Short text checked in characters AND in bytes, because the Oracle columns count bytes: 41 "é"
 * are 41 characters but 82 bytes, and would not fit a VARCHAR2(80). Too long gives 400, never the
 * database's ORA-12899 (a 500). Trimmed; with `clean: true` it goes through cleanText first.
 * @param {{ min?: number, max: number, maxBytes?: number, clean?: boolean }} options
 */
export function boundedText({ min = 1, max, maxBytes = max, clean = false }) {
  const checked = z
    .string()
    .min(min, `At least ${min} characters.`)
    .max(max, `At most ${max} characters.`)
    .refine((value) => utf8Bytes(value) <= maxBytes, `Too long: at most ${maxBytes} bytes (an emoji counts as 4).`);
  return clean ? z.string().max(max * 4).transform(cleanText).pipe(checked) : z.string().trim().pipe(checked);
}

/**
 * Plain text: cleaned first (cleanText), then checked in characters AND in bytes, because the
 * Oracle columns count bytes (an emoji takes 4). Optional text that is empty after cleaning is null.
 * Used by the community and research routes.
 */
export function plainText({ max, maxBytes = 4000, required = false }) {
  const cleaned = z
    .string()
    .max(max * 4)
    .transform(cleanText)
    .pipe(
      z
        .string()
        .max(max, `At most ${max} characters.`)
        .refine((value) => utf8Bytes(value) <= maxBytes, `Too long: at most ${maxBytes} bytes (an emoji counts as 4).`),
    );
  if (required) return cleaned.pipe(z.string().min(1, 'Required.'));
  return cleaned.nullish().transform((value) => value || null);
}
