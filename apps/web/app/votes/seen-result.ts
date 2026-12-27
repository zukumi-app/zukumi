import type { Id } from '@zukumi/model';
import { remember } from '../session/remember';

const key = 'zukumi-seen-vote';

/** Whether this browser has already put the result away. Only one vote per board can be recent. */
export function hasSeenResult(storage: Pick<Storage, 'getItem'>, vote: Id): boolean {
  return storage.getItem(key) === vote;
}

export function rememberSeenResult(storage: Pick<Storage, 'setItem'>, vote: Id): void {
  remember(storage, key, vote);
}
