import { fullSize } from '@zukumi/model/service';

/** The sizes a note on the board tries, up to the greatest one the first note may have. */
const sizes = [24, 20, 18, 16, 14, 12];
export const greatestSize = 24;
/** What the note leaves for words, above its lower edge. */
const room = 160;
const lineHeight = 1.3;

/** Pixels for board units, as a board opens with its usual size. */
export const onPage = (units: number): number => units * fullSize;

/** Sizes and centres the text of a field the way the board will draw it, so that nothing jumps. */
export function fitText({ style }: HTMLElement, heightNow: () => number): void {
  style.paddingTop = '0px';
  style.height = '0px';
  let height = 0;
  for (const size of sizes) {
    style.fontSize = `${String(onPage(size))}px`;
    style.lineHeight = `${String(onPage(size * lineHeight))}px`;
    height = heightNow();
    if (height <= onPage(room)) break;
  }
  style.height = `${String(onPage(room))}px`;
  style.paddingTop = `${String(Math.max(0, (onPage(room) - height) / 2))}px`;
}
