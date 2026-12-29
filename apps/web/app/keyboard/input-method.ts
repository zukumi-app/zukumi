/** Browsers give this number to every key that an input method takes. */
const takenKey = 229;

/** The types call the number outdated, but one browser tells in no other way. */
interface NumberedKey {
  readonly isComposing: boolean;
  readonly keyCode: number;
}

/**
 * Enter and Escape choose or drop characters while an input method composes them. Whatever
 * else listens would rename, send or close something at the same time. WebKit ends the composition before it
 * reports the key, so only the number is left to tell by. The field on the board looks after itself.
 */
export function keepComposingKeys(target: EventTarget): void {
  target.addEventListener('keydown', keep, { capture: true });
}

function keep(event: Event): void {
  const { target } = event;
  const isInField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (isInField && event instanceof KeyboardEvent && isTaken(event)) {
    event.stopImmediatePropagation();
  }
}

function isTaken({ isComposing, keyCode }: NumberedKey): boolean {
  return isComposing || keyCode === takenKey;
}
