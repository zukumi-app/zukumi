/** Side from which a script and the columns of a board run. */
export type Direction = 'ltr' | 'rtl';

const rightToLeft: ReadonlySet<string> = new Set(['ar', 'fa', 'he', 'ur']);

export function directionFor(language: string): Direction {
  return rightToLeft.has(language.replace(/-.*/, '')) ? 'rtl' : 'ltr';
}
