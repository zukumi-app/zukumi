type Load<T> = () => Promise<T>;
/** Resolves once the person wants to try again. */
export type AskAgain = (hasFailedBefore: boolean) => Promise<void>;

/** Goes on asking until everything is there, so that nobody is left with an empty place. */
export function untilLoaded<T>(load: Load<T>, askAgain: AskAgain): Load<T> {
  return async () => {
    for (let failures = 0; ;) {
      try {
        return await load();
      } catch {
        failures += 1;
        await askAgain(failures > 1);
      }
    }
  };
}
