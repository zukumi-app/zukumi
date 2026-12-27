const longest = 250;

/** Acts when a key is let go after a short press. Another key in between takes it back. */
export class ReleaseKey {
  #pressed: { readonly code: string; readonly at: number; readonly act: () => void } | null = null;

  press(code: string, now: number, act: () => void): void {
    // A held key repeats.
    if (this.#pressed?.code !== code) this.#pressed = { code, at: now, act };
  }

  release(code: string, now: number): void {
    const pressed = this.#pressed;
    if (pressed?.code !== code) return;
    this.cancel();
    if (now - pressed.at < longest) pressed.act();
  }

  cancel(): void {
    this.#pressed = null;
  }
}
