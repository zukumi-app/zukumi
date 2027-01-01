import { orderBetween, orderRun, type BoardObject, type Id, type Operation } from '@zukumi/model';
import type { Frame } from './frame-order';

/** Moves one frame within the list. Only its own rank changes, unless there is no room for it. */
export function moveFrame(frames: readonly Frame[], from: number, to: number): Operation[] {
  const moved = frames[from];
  const target = Math.min(Math.max(0, to), frames.length - 1);
  if (moved === undefined || target === from) return [];
  const others = frames.toSpliced(from, 1);
  const before = others[target - 1]?.props.position ?? null;
  const after = others[target]?.props.position ?? null;
  const own = freeRank(before, after);
  if (own !== null) return [rankOf(moved.id, own)];
  const ranks = orderRun(null, null, frames.length);
  return others.toSpliced(target, 0, moved).flatMap(({ id, props }, index): Operation[] => {
    const rank = ranks[index] ?? props.position;
    return rank === props.position ? [] : [rankOf(id, rank)];
  });
}

/** Several people or many moves can leave nothing between two frames. */
function freeRank(before: string | null, after: string | null): string | null {
  if (before !== null && after !== null && before >= after) return null;
  const rank = orderBetween(before, after);
  return rank === before || rank === after ? null : rank;
}

/** What a frame holds, also within frames in it, but not more than wanted. */
export function contentOf(
  frame: Id,
  byHolder: ReadonlyMap<Id | null, readonly BoardObject[]>,
  most: number,
): BoardObject[] {
  const found: BoardObject[] = [];
  const waiting = [frame];
  for (const holder of waiting) {
    for (const object of byHolder.get(holder) ?? []) {
      if (found.length === most) return found;
      found.push(object);
      waiting.push(object.id);
    }
  }
  return found;
}

/** Where something lands that is let go at this height, given the upper edges and heights of all. */
export function indexAt(y: number, boxes: readonly { top: number; height: number }[]): number {
  const index = boxes.findIndex(({ top, height }) => y < top + height / 2);
  return index === -1 ? boxes.length : index;
}

function rankOf(object: Id, position: string): Operation {
  return { op: 'set', object, props: { position } };
}
