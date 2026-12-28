import { rememberPerson } from '../session/same-person';

export interface Turns {
  /**
   * Does the work once all earlier work with the same key has ended, however that was. Whoever has signed in
   * meanwhile must not change anything in the name of somebody else, so then nothing happens at all.
   */
  readonly take: (key: string, work: () => Promise<unknown>) => Promise<void>;
  /** Resolves once everything asked for so far has ended. */
  readonly settled: () => Promise<void>;
}

/** Lets requests about the same thing reach the server one by one, in the order they were asked for. */
export function createTurns(): Turns {
  const last = new Map<string, Promise<unknown>>();
  const isSamePerson = rememberPerson();
  return {
    take: async (key, work) => {
      const turn = (last.get(key) ?? Promise.resolve()).then(async () => {
        if (isSamePerson()) await work();
      });
      last.set(
        key,
        turn.catch(() => undefined),
      );
      await turn;
    },
    settled: async () => {
      await Promise.all(last.values());
    },
  };
}
