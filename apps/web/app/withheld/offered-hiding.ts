import { isVeiled, type BoardObject, type Id } from '@zukumi/model';

export type HidingAction = 'hide_from_others' | 'show_to_others';

/** Hides one frame or object at a time. A frame takes along everything that is prepared in it. */
export function offeredHiding(
  selected: readonly BoardObject[],
  { mayHide, own }: { readonly mayHide: boolean; readonly own: ReadonlySet<Id> },
): HidingAction | null {
  const [object, ...others] = selected;
  if (object === undefined || others.length > 0 || object.kind === 'hidden_sheet') return null;
  if (isVeiled(object)) return own.has(object.id) ? 'show_to_others' : null;
  return mayHide ? 'hide_from_others' : null;
}
