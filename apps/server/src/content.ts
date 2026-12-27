import { readFileSync } from 'node:fs';
import type { Language } from '@zukumi/model';

// The built server lies as deep as its sources, so the path holds for both.
const contentRoot = new URL('../content/', import.meta.url);

/** Reads content that people have written, one file per language. Fails if it is missing. */
export function readContent(language: Language, name: string): unknown {
  return JSON.parse(readFileSync(new URL(`${language}/${name}.json`, contentRoot), 'utf8'));
}
