import { areTextsLocked, isVeiled, type BoardObject } from '@zukumi/model';

/**
 * Locked objects and frames with hidden contents stay as they are for everybody, protected ones for
 * all without full access.
 */
export function isFixed(object: BoardObject, mayProtect: boolean): boolean {
  return object.props.locked || isClosed(object, mayProtect);
}

/** The same for what is written in it. A locked table can still be filled. */
export function isTextFixed(object: BoardObject, mayProtect: boolean): boolean {
  return areTextsLocked(object) || isClosed(object, mayProtect);
}

function isClosed(object: BoardObject, mayProtect: boolean): boolean {
  return isVeiled(object) || (object.props.protected && !mayProtect);
}

/** The sign for the selection. What says most about it comes first. */
export function holdOf(objects: readonly BoardObject[]): 'veiled' | 'protected' | 'locked' | null {
  if (objects.length === 0) return null;
  if (objects.every(isVeiled)) return 'veiled';
  if (objects.every(({ props }) => props.protected)) return 'protected';
  return objects.every(({ props }) => props.locked) ? 'locked' : null;
}
