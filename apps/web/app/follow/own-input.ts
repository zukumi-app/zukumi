/** Somebody who stops typing for so long may have left the field open. */
const typingPause = 3_000;
/** A wheel or trackpad only reports single steps, never that somebody has let go of it. */
const scrollingPause = 1_000;

/** Knows whether the person is in the middle of something, so that nobody else moves their view. */
export class OwnInput {
  #typedAt = -Infinity;
  #scrolledAt = -Infinity;

  typed(): void {
    this.#typedAt = Date.now();
  }

  scrolled(): void {
    this.#scrolledAt = Date.now();
  }

  isActing({
    isWriting,
    isDragging,
  }: Readonly<Record<'isWriting' | 'isDragging', boolean>>): boolean {
    const now = Date.now();
    const isTyping = isWriting && now - this.#typedAt < typingPause;
    return isTyping || isDragging || now - this.#scrolledAt < scrollingPause;
  }
}
