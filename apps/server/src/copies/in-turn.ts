import type { Id } from '@zukumi/model';

/**
 * Does what one person asks for one after the other. So a repeated request finds the result of the
 * first one, instead of copying everything once more for nothing.
 */
export class InTurn {
  private readonly last = new Map<Id, Promise<void>>();

  async during<T>(person: Id, work: () => Promise<T>): Promise<T> {
    const own = (this.last.get(person) ?? Promise.resolve()).then(work);
    const end = own.then(
      () => undefined,
      // Whoever has asked for it hears of the failure. The next one only waits.
      () => undefined,
    );
    this.last.set(person, end);
    try {
      return await own;
    } finally {
      if (this.last.get(person) === end) this.last.delete(person);
    }
  }
}
