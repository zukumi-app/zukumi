const quietTime = 1_500;

/**
 * Swallows keys after writing has ended without the person wanting it. What they are still typing
 * would otherwise turn into shortcuts.
 */
export class KeyMute {
  #until = 0;

  start(now: number): void {
    this.#until = now + quietTime;
  }

  /** Whether to ignore a key. Going on typing prolongs the quiet. */
  swallows(now: number): boolean {
    if (now >= this.#until) return false;
    this.start(now);
    return true;
  }

  end(): void {
    this.#until = 0;
  }
}
