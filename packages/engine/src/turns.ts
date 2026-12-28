/** Milliseconds of work, after which the board gets its turn again. */
export const LONGEST_WORK = 10;

/** Divides long work, so that the page can react to people in between. */
export class Turns {
  #start = performance.now();

  get isOver(): boolean {
    return performance.now() - this.#start >= LONGEST_WORK;
  }

  /**
   * Waits until everybody else has had their turn. A message arrives without delay, while browsers let
   * the timers of a hidden page wait for a second.
   */
  async pass(): Promise<void> {
    const { port1, port2 } = new MessageChannel();
    await new Promise((resolve) => {
      port1.onmessage = resolve;
      port2.postMessage(null);
    });
    port1.close();
    this.#start = performance.now();
  }
}

/** Does work that comes in small steps while the page goes on. Little work is done in one go. */
export async function inTurns<Result>(steps: Iterator<unknown, Result>): Promise<Result> {
  const turns = new Turns();
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    if (turns.isOver) await turns.pass();
  }
}
