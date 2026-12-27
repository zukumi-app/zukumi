import type { Id } from '@zukumi/model';

/** How far the lower corners of a sheet stand off the board, from 0 to 1. */
export interface Curl {
  readonly left: number;
  readonly right: number;
}

/** One corner always stands off visibly, the other one less. */
const visible = { least: 0.75, most: 1 };
const other = { least: 0.1, most: 0.6 };

/** Every sheet bends a little differently, but the same one always in the same way. */
export function curlOf(id: Id): Curl {
  const hash = hashOf(id);
  const higher = within(visible, (hash & 0xff) / 0xff);
  const lower = within(other, ((hash >>> 8) & 0xff) / 0xff);
  const isLeftHigher = ((hash >>> 16) & 1) === 0;
  return isLeftHigher ? { left: higher, right: lower } : { left: lower, right: higher };
}

function within({ least, most }: { least: number; most: number }, share: number): number {
  return least + (most - least) * share;
}

/** FNV-1a with a final mix, so that ids that differ in one digit look different as well. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}
