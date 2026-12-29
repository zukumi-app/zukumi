import type { BoardObject, BoardState, Id } from '@zukumi/model';
import { isAnonymous } from '../object-info/marks.ts';

type Objects = BoardState['objects'];

/**
 * The notes nobody may be named for. Whoever works on one is likely the one who has written it. Those
 * from a template have no author either, but that is no secret.
 */
export class NamelessNotes {
  private readonly asked = new Set<Id>();
  private readonly fromTemplate = new Set<Id>();
  private latest: { readonly objects: Objects; readonly done: Promise<void> } | undefined;
  private readonly thoseFromTemplates: (notes: readonly Id[]) => Promise<ReadonlySet<Id>>;

  constructor(thoseFromTemplates: (notes: readonly Id[]) => Promise<ReadonlySet<Id>>) {
    this.thoseFromTemplates = thoseFromTemplates;
  }

  /** Until it is known where a note without an author comes from, it counts as one of them. */
  has(object: BoardObject): boolean {
    return isAnonymous(object) && !this.fromTemplate.has(object.id);
  }

  /**
   * Has to be called regularly with everything on the board. Looks through it only after a change, and
   * everybody who comes meanwhile shares one attempt. After a failure the next one tries again.
   */
  learn(objects: Objects): Promise<void> {
    if (this.latest?.objects !== objects) {
      this.latest = { objects, done: this.lookThrough(objects, this.latest?.done) };
    }
    return this.latest.done;
  }

  /** Asks only about what is new, so it waits until the answers before are known. */
  private async lookThrough(objects: Objects, before = Promise.resolve()): Promise<void> {
    // A failure belongs to those who have asked for that attempt.
    await before.catch(() => undefined);
    const unknown = [...objects.values()]
      .filter((object) => isAnonymous(object) && !this.asked.has(object.id))
      .map(({ id }) => id);
    if (unknown.length === 0) return;
    try {
      const found = await this.thoseFromTemplates(unknown);
      for (const id of unknown) this.asked.add(id);
      for (const id of found) this.fromTemplate.add(id);
    } catch (error) {
      if (this.latest?.objects === objects) this.latest = undefined;
      throw error;
    }
  }
}
