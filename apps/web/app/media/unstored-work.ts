/** Files the person has added that this browser has not stored yet. The page asks before it loses them. */
export class UnstoredWork {
  readonly #running = new Set<Promise<void>>();

  async hold(work: Promise<void>): Promise<void> {
    this.#running.add(work);
    globalThis.addEventListener('beforeunload', askToStay);
    try {
      await work;
    } finally {
      this.#running.delete(work);
      if (this.#running.size === 0) globalThis.removeEventListener('beforeunload', askToStay);
    }
  }

  /** Once everything held until now is stored or has failed. */
  async settled(): Promise<void> {
    await Promise.allSettled(this.#running);
  }
}

function askToStay(event: Event): void {
  event.preventDefault();
}
