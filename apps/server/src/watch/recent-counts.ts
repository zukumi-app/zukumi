const defaultWindowMs = 15 * 60_000;

/** Both only grow, until the server starts anew. */
export interface Counts {
  readonly answered: number;
  readonly failed: number;
}

/** What several servers have counted over the last minutes. Each look adds what has happened since. */
export class RecentCounts {
  private samples: readonly (Counts & { readonly at: number })[] = [];
  private readonly last = new Map<string, Counts>();
  private readonly windowMs: number;

  constructor(windowMs = defaultWindowMs) {
    this.windowMs = windowMs;
  }

  /** By address of the server. `null` if it could not be asked, which says nothing about its counts. */
  look(servers: ReadonlyMap<string, Counts | null>, now: Date): Counts {
    const at = now.getTime();
    const added = [...servers].flatMap(([address, counts]) => {
      if (counts === null) return [];
      const before = this.last.get(address);
      this.last.set(address, counts);
      // The first look at a server only shows where it starts.
      return before === undefined ? [] : [{ at, ...countSince(before, counts) }];
    });
    this.samples = [...this.samples, ...added].filter((sample) => sample.at > at - this.windowMs);
    return this.samples.reduce<Counts>(
      (sum, { answered, failed }) => ({
        answered: sum.answered + answered,
        failed: sum.failed + failed,
      }),
      { answered: 0, failed: 0 },
    );
  }
}

/** A server that has started anew counts from zero again. */
function countSince(before: Counts, now: Counts): Counts {
  const { answered, failed } = now;
  if (answered < before.answered || failed < before.failed) return { answered, failed };
  return { answered: answered - before.answered, failed: failed - before.failed };
}
