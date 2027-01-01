import type { Preferences, PreferencesPatch } from '@zukumi/model/service';

/** Board units between two lines of the grid. */
const sizes = { fine: 10, medium: 20, coarse: 50 } as const;

export function gridFor(choice: Preferences['grid']): { readonly size: number } | null {
  return choice === 'off' ? null : { size: sizes[choice] };
}

/** A change of the grid also says how fine it is or was, so that one click can bring it back. */
export function withGridStep(
  { grid: before }: Pick<Preferences, 'grid'>,
  change: PreferencesPatch,
): PreferencesPatch {
  if (change.grid === undefined) return change;
  const gridStep = change.grid === 'off' ? before : change.grid;
  return gridStep === 'off' ? change : { ...change, gridStep };
}
