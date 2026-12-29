/**
 * The codes a code is a variant of, the nearest first: "de-DE-x-by" is one of "de-DE" and of "de".
 * Regions below a country have no code of their own, so they stand behind an "x" for private use.
 */
export function broaderCodes(code: string): string[] {
  const parts = code.split('-');
  return parts
    .map((_, index) => parts.slice(0, index))
    .filter((shorter) => shorter.length > 0 && shorter.at(-1) !== 'x')
    .map((shorter) => shorter.join('-'))
    .toReversed();
}

/** The part of a code that the browser knows names for. */
export function publicCode(code: string): string {
  return code.replace(/-x-.*$/, '');
}
