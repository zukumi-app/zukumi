import { nextTick } from 'vue';
import { typeInto } from '../keyboard/type-into';
import type { TypedAhead } from './typed-ahead';

const keys = new Map([
  ['\t', 'Tab'],
  ['\n', 'Enter'],
]);
const bubbling = { bubbles: true, cancelable: true };

export const enter: KeyboardEventInit = { ...bubbling, key: 'Enter' };

export function insert(text: string): void {
  typeInto(document.activeElement, text);
}

/** Reads the modifiers, too, when it gets the key that was pressed. */
export function press(target: Element | null, key: KeyboardEventInit): void {
  const isLeft = target?.dispatchEvent(new KeyboardEvent('keydown', key));
  if (isLeft === true && key.key === 'Enter' && target instanceof HTMLInputElement) {
    // A browser only presses the button of a form for a key that comes from a person.
    target.form?.querySelector<HTMLElement>('[type=submit]')?.click();
  }
}

/** Scripts cannot move the caret with keys here, but the waiting field has already done it. */
export function placeCaret(
  target: HTMLInputElement | HTMLTextAreaElement,
  field: HTMLTextAreaElement,
  length: number,
): void {
  const offset = (target.selectionStart ?? length) - length;
  const [from, to] = [field.selectionStart, field.selectionEnd].map(
    (end) => offset + Math.min(length, field.value.slice(0, end).replaceAll('\t', '').length),
  );
  target.setSelectionRange(from ?? null, to ?? null, field.selectionDirection);
}

/** In a text on the board the keys may lead to another one, where the rest belongs. */
export async function writeOnBoard({ moves, pressed }: TypedAhead, last: string): Promise<void> {
  for (const { text, key: move } of [...moves, { text: last, key: pressed }]) {
    for (const step of text.split(/([\t\n])/u)) {
      const key = keys.get(step);
      if (key === undefined) insert(step);
      else press(document.activeElement, { ...bubbling, key });
      // The field reads what has been inserted before the next key.
      await nextTick();
    }
    if (move !== null) press(document.activeElement, move);
  }
}
