import { expect } from 'vitest';

/** Stands in for any text that fits. The test library does not tell its type. */
export function matchingText(pattern: RegExp): unknown {
  const text: unknown = expect.stringMatching(pattern);
  return text;
}
