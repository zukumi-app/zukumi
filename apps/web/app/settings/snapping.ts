import type { Preferences } from '@zukumi/model/service';

/** Board units between two lines of the grid. */
const sizes = { fine: 10, medium: 20, coarse: 50 } as const;

export function gridFor(choice: Preferences['grid']): { readonly size: number } | null {
  return choice === 'off' ? null : { size: sizes[choice] };
}
