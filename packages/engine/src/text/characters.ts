const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function graphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment);
}

/** Emoji, and symbols like arrows, stars and check marks. The board font has hardly any of them. */
const PICTURE =
  /\p{Emoji_Presentation}|[\uFE0F\u20E3\u2190-\u21FF\u2300-\u27BF\u2900-\u297F\u2B00-\u2BFF]/u;

/** Whether a grapheme is, or a longer text contains, a picture. */
export function hasPicture(text: string): boolean {
  return PICTURE.test(text);
}

const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;

export function hasRightToLeft(text: string): boolean {
  return RIGHT_TO_LEFT.test(text);
}

export type TextDirection = 'ltr' | 'rtl';

/** The first letter decides, as with `dir="auto"`. */
export function directionOf(text: string): TextDirection {
  const firstLetter = /\p{L}/u.exec(text)?.[0];
  return firstLetter !== undefined && hasRightToLeft(firstLetter) ? 'rtl' : 'ltr';
}
