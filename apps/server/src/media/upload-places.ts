import type { Id } from '@zukumi/model';
import { ProblemException } from '../http/problem.ts';

/** Each upload can take twice the size of the largest picture in memory. */
export const uploadsAtOnce = { perPerson: 3, perInstance: 12 } as const;

/** Decides who may send a picture right now. Everybody else may try again a moment later. */
export class UploadPlaces {
  private readonly taken = new Map<Id, number>();
  private total = 0;

  /** Keeps a place for the person until the work is done or has failed. */
  async during<T>(person: Id, work: () => Promise<T>): Promise<T> {
    const own = this.taken.get(person) ?? 0;
    if (own >= uploadsAtOnce.perPerson || this.total >= uploadsAtOnce.perInstance) {
      throw new ProblemException('rate_limited');
    }
    this.count(person, 1);
    try {
      return await work();
    } finally {
      this.count(person, -1);
    }
  }

  private count(person: Id, change: 1 | -1): void {
    this.total += change;
    const own = (this.taken.get(person) ?? 0) + change;
    if (own === 0) this.taken.delete(person);
    else this.taken.set(person, own);
  }
}
