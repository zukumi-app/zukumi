import { readonly, shallowRef } from 'vue';

const pause = 10_000;

const current = shallowRef('');
/** Text of the live region. */
export const announcement = readonly(current);

/** Says something once. The same text twice in a row is said twice. */
export function announce(text: string): void {
  // Screen readers only notice a difference, an invisible character makes one.
  current.value = current.value === text ? `${text}\u200B` : text;
}

/** Collects the changes of others, so that a busy board does not talk without a break. */
export class ChangeBundle {
  readonly #say: (count: number) => void;
  #count = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(say: (count: number) => void) {
    this.#say = say;
  }

  add(count: number): void {
    this.#count += count;
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#say(this.#count);
      this.#count = 0;
    }, pause);
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#count = 0;
  }
}
