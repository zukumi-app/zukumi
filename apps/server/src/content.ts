import { existsSync, readFileSync } from 'node:fs';
import type { Language } from '@zukumi/model';

// The built server lies as deep as its sources, so the path holds for both.
const contentRoot = new URL('../content/', import.meta.url);

/** Reads the drawing of a demo person. Fails if it is missing. */
export function readPortrait(key: string): Buffer {
  return readFileSync(new URL(`people/${key}.png`, contentRoot));
}

/** Whether somebody has written it in this language. */
function hasContent(language: Language, name: string): boolean {
  return existsSync(pathOf(language, name));
}

/**
 * Reads content that people have written, one file per language. In English where nobody has
 * translated it. Fails if that is missing too.
 */
export function readContent(language: Language, name: string): unknown {
  const written = hasContent(language, name) ? language : 'en';
  return JSON.parse(readFileSync(pathOf(written, name), 'utf8'));
}

function pathOf(language: Language, name: string): URL {
  return new URL(`${language}/${name}.json`, contentRoot);
}
