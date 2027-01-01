import { isClearable, isVeiled, kinds, type BoardObject } from '@zukumi/model';

/** Something locked that holds others stays as it is, but what it holds can be emptied. */
export function canBeCleared(object: BoardObject): boolean {
  if (kinds[object.kind].abilities.holds.length > 0) return !isVeiled(object);
  return !object.props.locked && !object.props.protected && isClearable(object);
}
