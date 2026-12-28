import type { BoardClient } from '../client/index.ts';
import type { QueuedTransaction } from '../client/queue.ts';
import { createHistory, type History, type HistoryStep } from '../history.ts';
import type { BoardObject } from '../objects.ts';
import type { Operation, Overruled } from '../operations.ts';
import { epoch, noteObject, testId, transaction } from './factories.ts';

export const note = testId(1);
export const other = testId(2);
/** The transaction of the person. */
export const id = testId(0x101);

export function view(
  objects: readonly BoardObject[],
  waiting: readonly Operation[] = [],
): Pick<BoardClient, 'get' | 'ids' | 'pending'> {
  const pending: QueuedTransaction[] = [
    {
      transaction: transaction(testId(0x300), ...waiting),
      base: { epoch, seq: 0 },
      createdAt: 0,
      texts: [],
      conditional: false,
      own: {},
    },
  ];
  return {
    pending,
    get: (wanted) => objects.find((object) => object.id === wanted),
    ids: () => objects.map((object) => object.id),
  };
}

export function step(overrides: Partial<HistoryStep> = {}): HistoryStep {
  return { undo: [], redo: [], selectBefore: [], selectAfter: [], ...overrides };
}

export function setX(x: number): { op: 'set'; object: string; props: { x: number } } {
  return { op: 'set', object: note, props: { x } };
}

/** The person has moved the note from 0 to 1, saved with the number 11. */
export function movedNote(overruled: Overruled[] = []): History {
  const history = createHistory();
  history.record(
    step({ undo: [setX(0)], redo: [setX(1)], selectBefore: [other], selectAfter: [note] }),
  );
  history.settle(transaction(id, setX(1)), {
    transaction: id,
    status: 'accepted',
    seq: 11,
    overruled,
    previous: { [note]: 1 },
  });
  return history;
}

export const moved = noteObject(note, { x: 1 }, { changedSeqs: { x: 11 } });
