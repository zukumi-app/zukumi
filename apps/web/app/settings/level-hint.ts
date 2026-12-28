import { remember } from '../session/remember';

const key = 'zukumi-more-used';
const usesBeforeHint = 3;

/**
 * Counts how often something behind "More" was used and says when it is time to suggest a higher
 * level, which happens only once. The number stays on this device, because it would be needless
 * knowledge at the account.
 */
export function suggestsLevel(
  isShown: boolean,
  storage: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  if (isShown) return false;
  const stored = Number(storage.getItem(key));
  const uses = (Number.isNaN(stored) ? 0 : stored) + 1;
  remember(storage, key, String(uses));
  return uses >= usesBeforeHint;
}
