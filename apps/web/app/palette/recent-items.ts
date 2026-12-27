import { z } from 'zod';
import { remember } from '../session/remember';

const key = 'zukumi-palette';
const most = 5;
const storedSchema = z.array(z.string()).max(most);

/** What was used last, only on this device. */
export function recentItems(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    return storedSchema.parse(JSON.parse(storage.getItem(key) ?? '[]'));
  } catch {
    // Somebody else has written there. Without the list only the order differs.
    return [];
  }
}

export function rememberItem(storage: Pick<Storage, 'getItem' | 'setItem'>, id: string): void {
  const others = recentItems(storage).filter((other) => other !== id);
  remember(storage, key, JSON.stringify([id, ...others].slice(0, most)));
}
