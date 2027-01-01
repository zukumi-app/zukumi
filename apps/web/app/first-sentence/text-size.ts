import { fullSize } from '@zukumi/model/service';

/** The sizes a note on the board tries, up to the greatest one the first note may have. */
const sizes = [24, 20, 18, 16, 14, 12];
export const greatestSize = 24;
/** What the note leaves for words, above its lower edge. */
const room = 160;
const lineHeight = 1.3;

/** Pixels for board units, as a board opens with its usual size. */
export const onPage = (units: number): number => units * fullSize;

/** Safari on a phone enlarges the whole page when somebody writes in a field with a smaller font. */
const smallestFont = 16;

type FieldStyle = Pick<
  CSSStyleDeclaration,
  'fontSize' | 'height' | 'lineHeight' | 'paddingTop' | 'setProperty'
>;

/**
 * Sizes and centres the text of a field the way the board will draw it, so that nothing jumps. A field
 * whose font would be too small is laid out larger, and the page shows it smaller by the same factor.
 */
export function fitText({ style }: { readonly style: FieldStyle }, heightNow: () => number): void {
  style.paddingTop = '0px';
  style.height = '0px';
  let enlarged = 1;
  let height = 0;
  for (const size of sizes) {
    enlarged = Math.max(1, smallestFont / onPage(size));
    style.setProperty('--enlarged', String(enlarged));
    style.fontSize = `${String(Math.max(smallestFont, onPage(size)))}px`;
    style.lineHeight = `${String(onPage(size * lineHeight) * enlarged)}px`;
    height = heightNow();
    if (height <= onPage(room) * enlarged) break;
  }
  const whole = onPage(room) * enlarged;
  style.height = `${String(whole)}px`;
  style.paddingTop = `${String(Math.max(0, (whole - height) / 2))}px`;
}
