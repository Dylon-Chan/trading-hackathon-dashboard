/**
 * Zod pieces every reader shares. The wire writes numbers as numbers or as decimal strings
 * (Moomoo sends "100251.442"), ids as numbers or strings, and JSON inside strings.
 */

import { z } from "zod";

/** A finite number, or a string that is one. Rejects "", "null" and NaN. */
export const numeric = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i)
    .transform(Number),
]);

/** An id the wire sends as a number or a string. */
export const idText = z.union([z.string().min(1), z.number().int()]).transform(String);

/** `{ data: [...] }` list envelopes and bare arrays both give the array. */
export function itemsOf(body: unknown): readonly unknown[] {
  if (Array.isArray(body)) return body;
  const envelope = z.object({ data: z.array(z.unknown()) }).safeParse(body);
  return envelope.success ? envelope.data.data : [];
}

/** `JSON.parse` that returns `undefined` instead of throwing. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
