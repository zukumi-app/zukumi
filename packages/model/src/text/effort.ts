import { limits } from '../limits.ts';

/**
 * Work Yjs may do for one transaction, in look-ups of single items. A crafted update can make it
 * compare every item with every other one, which would block the server for seconds.
 */
export class Effort {
  #spent = 0;

  get isExceeded(): boolean {
    return this.#spent > limits.textSteps;
  }

  /** Throws when the limit is reached. Nothing else can stop Yjs in the middle of its work. */
  spend(steps: number): void {
    this.#spent += steps;
    if (this.isExceeded) throw new Error('The texts need too much work');
  }
}
