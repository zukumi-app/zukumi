/** How many units of the board font its size has. Letters are whole units wide in the font. */
const FONT_UNITS = 1000;
/** Letters that stand side by side without changing their shape. The soft hyphen has no width. */
const PLAIN_LETTER = /^[\u0020-\u007E\u00A0-\u00AC\u00AE-\u024F\u2010-\u2026\u20AC]$/;
/** Other fonts space small text more widely, which shows best at the smallest size of a note. */
const SMALL_SIZE = 12;
/** What browsers may add to a letter of that size by rounding, in pixels. */
const MOST_ROUNDING = 0.02;

/** Width of a text in pixels, or null if only the browser can tell it. */
export type CommonWidth = (text: string, fontSize: number) => number | null;

/**
 * Browsers round the widths of letters differently, which now and then breaks a line elsewhere.
 * Sums of whole font units, for letters and for the kerning between them, are equal in all of them.
 */
export function createCommonWidth(
  measured: (text: string, fontSize: number) => number,
): CommonWidth {
  const letters = new Map<number, number | null>();
  const kernings = new Map<number, number>();

  function unitsOf(code: number): number | null {
    const known = letters.get(code);
    if (known !== undefined) return known;
    const letter = String.fromCharCode(code);
    const units = PLAIN_LETTER.test(letter) ? Math.round(measured(letter, FONT_UNITS)) : null;
    const isScalable =
      units !== null &&
      Math.abs(measured(letter, SMALL_SIZE) - (units * SMALL_SIZE) / FONT_UNITS) <= MOST_ROUNDING;
    const found = isScalable ? units : null;
    letters.set(code, found);
    return found;
  }

  function kerningOf(first: number, second: number): number {
    const key = first * 0x10000 + second;
    const known = kernings.get(key);
    if (known !== undefined) return known;
    const [left, right] = [String.fromCharCode(first), String.fromCharCode(second)];
    const units = Math.round(
      measured(left + right, FONT_UNITS) - measured(left, FONT_UNITS) - measured(right, FONT_UNITS),
    );
    kernings.set(key, units);
    return units;
  }

  return (text, fontSize) => {
    let sum = 0;
    let last: number | null = null;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      const units = unitsOf(code);
      if (units === null) return null;
      sum += last === null ? units : units + kerningOf(last, code);
      last = code;
    }
    return (sum * fontSize) / FONT_UNITS;
  };
}
