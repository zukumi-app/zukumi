import type { Id, Rect } from '@zukumi/model';

export interface Placed {
  readonly id: Id;
  readonly rect: Rect;
  /** The frame that holds it. */
  readonly parent?: Id | null;
}

/** What a frame holds follows the frame at once. */
export function inReadingOrder<T extends Placed>(objects: Iterable<T>): T[] {
  const all = [...objects];
  const ids = new Set(all.map(({ id }) => id));
  const content = Map.groupBy(all, ({ parent = null }) =>
    parent !== null && ids.has(parent) ? parent : null,
  );
  const read = (holder: Id | null): T[] =>
    inLines(content.get(holder) ?? []).flatMap((object) => [object, ...read(object.id)]);
  return read(null);
}

/**
 * Lines from top to bottom, and within a line from left to right. Objects belong to a line if their
 * middles are at most half an object's height apart.
 */
function inLines<T extends Placed>(objects: readonly T[]): T[] {
  const rest = [...objects].sort((a, b) => {
    const down = middleOf(a) - middleOf(b);
    return down === 0 ? comparePlaces(a, b) : down;
  });
  const lines: T[][] = [];
  for (const object of rest) {
    const line = lines.at(-1);
    // The first object of a line decides, so that a slope does not pull everything into one line.
    const first = line?.[0];
    if (
      line !== undefined &&
      first !== undefined &&
      middleOf(object) - middleOf(first) <= Math.min(first.rect.height, object.rect.height) / 2
    ) {
      line.push(object);
    } else {
      lines.push([object]);
    }
  }
  return lines.flatMap((line) => line.sort(comparePlaces));
}

/** From left to right. The id decides between objects that begin at the same place. */
function comparePlaces(a: Placed, b: Placed): number {
  const across = a.rect.x - b.rect.x;
  return across === 0 ? compareIds(a, b) : across;
}

function middleOf({ rect }: Placed): number {
  return rect.y + rect.height / 2;
}

function compareIds(a: Placed, b: Placed): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
