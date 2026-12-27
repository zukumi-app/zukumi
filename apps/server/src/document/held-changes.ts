import { objectIdOf, type Entry, type Id, type TransactionRule } from '@zukumi/model';

/** Saved changes that nobody may see before a certain time. */
export class HeldChanges {
  private readonly untilByObject = new Map<Id, number>();
  private latest = 0;

  constructor(entries: readonly Entry[] = []) {
    this.add(entries);
  }

  add(entries: readonly Entry[]): void {
    for (const { shownAt, operations } of entries) {
      if (shownAt === undefined) continue;
      const until = Date.parse(shownAt);
      this.latest = Math.max(this.latest, until);
      for (const operation of operations) {
        this.untilByObject.set(objectIdOf(operation), until);
      }
    }
  }

  /** Milliseconds until everybody may see everything, 0 if they may already. */
  restAt(now: Date): number {
    return Math.max(0, this.latest - now.getTime());
  }

  holds(object: Id, now: Date): boolean {
    return (this.untilByObject.get(object) ?? 0) > now.getTime();
  }

  /**
   * Changing an object would send its new content along without the time from which it is shown. A new
   * layer key says nothing about the content.
   */
  ruleAt(now: Date): TransactionRule {
    return ({ object, isOnlyArranged }) =>
      !isOnlyArranged && this.holds(object, now) ? 'locked_by_round' : null;
  }
}
