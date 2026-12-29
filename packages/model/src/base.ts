// Every schema builds on this module, so the setting is there before the first one is created.
import './zod-setup.ts';
import { z } from 'zod';

const uuidV4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

/** UUID version 4 in lower case, so that equal ids are equal strings. */
export const idPattern = new RegExp(`^${uuidV4}$`);
export const idSchema = z.string().regex(idPattern);
/** Names of texts that belong to entries of collections: titles, cells and texts on connectors. */
export const entryFieldPattern = new RegExp(`^(?:title|caption|cell/${uuidV4})/${uuidV4}$`);
export type Id = z.infer<typeof idSchema>;

/** Running number per board. The first entry has the number 1. */
export const seqSchema = z.int().min(0);
export type Seq = z.infer<typeof seqSchema>;

export const base64Schema = z.base64();
export type Base64 = z.infer<typeof base64Schema>;

/**
 * Object with any keys, taken over as it is. The usual schema for records drops the key `__proto__`
 * silently, but whoever sends it has to be told.
 */
export const recordSchema = z.custom<Record<string, unknown>>(isRecord);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One line without control characters and half surrogate pairs, some of which the database refuses. */
export function lineSchema(longest: number): z.ZodString {
  return z
    .string()
    .trim()
    .max(longest)
    .regex(/^[^\p{Cc}\p{Cs}]*$/u);
}

/** The first one is the source of all others. People see them in this order. */
export const languages = [
  'en',
  'de',
  'es',
  'fr',
  'it',
  'pt',
  'ru',
  'ar',
  'hi',
  'zh-Hans',
  'ja',
] as const;
/** They have texts, but nobody can choose them yet. */
export const upcomingLanguages = ['pt-PT'] as const;
export const languageSchema = z.enum(languages);
export type Language = z.infer<typeof languageSchema>;

export const standSchema = z.object({ epoch: idSchema, seq: seqSchema });
export type Stand = z.infer<typeof standSchema>;

export const pointSchema = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof pointSchema>;

export interface Rect extends Point {
  width: number;
  height: number;
}
