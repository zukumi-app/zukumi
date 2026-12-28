import { isVeiled, type BoardObject } from '@zukumi/model';

/** What somebody has to do before a fixed object can be changed. Unlocking alone may not do. */
export function canUnlock(object: BoardObject, mayProtect: boolean): boolean {
  const { props } = object;
  return props.locked && !isVeiled(object) && (!props.protected || mayProtect);
}
