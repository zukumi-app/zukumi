import type { PreferencesPatch, SettingKey } from '@zukumi/model/service';

/** The former values of settings that were changed together. */
export type Step = PreferencesPatch;

type Keys = readonly SettingKey[];

function only(step: Step, isWanted: (key: string) => boolean): Step {
  return Object.fromEntries(Object.entries(step).filter(([key]) => isWanted(key)));
}

const touches = (step: Step, keys: Keys) => keys.some((key) => key in step);

export function canUndo(steps: readonly Step[], keys: Keys): boolean {
  return steps.some((step) => touches(step, keys));
}

/** Takes back the latest change of the given settings. What else changed with them stays changed. */
export function undoLatest(
  steps: readonly Step[],
  keys: Keys,
): { readonly steps: readonly Step[]; readonly restored: PreferencesPatch } {
  const index = steps.findLastIndex((step) => touches(step, keys));
  const step = steps[index];
  if (step === undefined) return { steps, restored: {} };
  const isCovered = (key: string) => keys.some((covered) => covered === key);
  const rest = only(step, (key) => !isCovered(key));
  return {
    steps: steps.toSpliced(index, 1, ...(Object.keys(rest).length > 0 ? [rest] : [])),
    restored: only(step, isCovered),
  };
}
