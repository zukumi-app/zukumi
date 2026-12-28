import type { Id, Rect } from '../base.ts';
import { outerRect } from '../geometry/object-geometry.ts';
import { kinds } from '../kinds/index.ts';
import type { BoardObject, BoardState } from '../objects.ts';
import { revealOperations, type RevealedNote } from '../reveal.ts';
import { emptyTextField } from '../rich-text.ts';
import type { RoundArea } from '../rules/round.ts';
import { applyServerChange } from '../server-change.ts';
import { alice, boardState, testId } from './factories.ts';

export const look = { format: 'normal', scale: 1, color: 'mint' } as const;
export const area = { rect: { x: 0, y: 0, width: 1_000, height: 700 }, frame: null };
export const serverChange = { transaction: testId(0x101) };
export const frame = testId(1);

export function revealed(number: number, overrides: Partial<RevealedNote> = {}): RevealedNote {
  const id = testId(0x1000 + number);
  return { id, place: { x: 0, y: 0 }, look, text: emptyTextField(id), author: alice, ...overrides };
}

export function many(count: number): RevealedNote[] {
  return Array.from({ length: count }, (_, index) => revealed(index));
}

export function frameObject(rect: Rect, id = frame, parent: Id | null = null): BoardObject {
  const props = { ...kinds.frame.defaults(), ...rect, order: 'V00000', parent };
  const texts = { text: emptyTextField(id) };
  return { id, kind: 'frame', props, texts, createdSeq: 1, changedSeqs: {} };
}

export function sheetObject(id: Id, x: number, y: number): BoardObject {
  const props = { ...kinds.hidden_sheet.defaults(), ...look, x, y, order: 'V00001' };
  return { id, kind: 'hidden_sheet', props, texts: {}, createdSeq: 2, changedSeqs: {} };
}

export function reveal(
  objects: BoardObject[],
  notes: RevealedNote[],
  where: RoundArea = area,
): { state: BoardState; area: RoundArea } {
  const { operations, area: grown } = revealOperations(boardState(objects), where, notes);
  return {
    state: applyServerChange(boardState(objects), operations, serverChange).state,
    area: grown,
  };
}

export function heightOf({ rect }: RoundArea): number {
  if (rect === null) throw new Error('The whole board has no height');
  return rect.height;
}

export function rectsOf({ objects }: BoardState, kind = 'note'): Rect[] {
  return [...objects.values()]
    .filter((object) => object.kind === kind)
    .map((object) => outerRect(object, (id) => objects.get(id)));
}

export function overlapping(rects: readonly Rect[]): number {
  return rects.flatMap((a, index) =>
    rects
      .slice(index + 1)
      .filter(
        (b) =>
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      ),
  ).length;
}
