import { createBoardClient, type BoardClient } from '../client/index.ts';
import type { Outcome } from '../client/outcome.ts';
import type { OwnText, QueuedTransaction } from '../client/queue.ts';
import type { BoardDocument, BoardObject } from '../objects.ts';
import type {
  AcceptedResult,
  EntryOperation,
  Operation,
  Overruled,
  Transaction,
  TransactionResult,
} from '../operations.ts';
import { epoch, noteObject, richText, testId } from './factories.ts';

export const note = testId(1);
export const other = testId(2);
export const [first, second, third] = [testId(0x101), testId(0x102), testId(0x103)];
export const foreign = testId(0x201);

export function board(objects: BoardObject[] = [noteObject(note)], seq = 10): BoardDocument {
  return { epoch, seq, objects };
}

export function clientWith(document = board(), now = 0): BoardClient {
  const client = createBoardClient({ now: () => now });
  client.load(document, []);
  return client;
}

export function setX(x: number, object = note): Extract<Operation, { op: 'set' }> {
  return { op: 'set', object, props: { x } };
}

/** The same change in an entry. The note was created with the number 1. */
export function savedX(x: number, previous = 1): EntryOperation {
  return { ...setX(x), previous };
}

export function text(update: string, object = note): Operation {
  return { op: 'text', object, field: 'text', generation: object, update };
}

export function ownText(content: string, object = note): OwnText {
  return { object, field: 'text', content: richText(content) };
}

export function accepted(
  id: string,
  seq: number,
  overruled: Overruled[] = [],
  previous: Record<string, number> = { [note]: 1 },
): AcceptedResult {
  return { transaction: id, status: 'accepted', seq, overruled, previous };
}

export function rejected(id: string): TransactionResult {
  return { transaction: id, status: 'rejected', reason: 'invalid' };
}

export function receiveResults(client: BoardClient, ...results: TransactionResult[]): Outcome {
  return client.receive({ type: 'results', results });
}

export function xOf(client: BoardClient): number | undefined {
  return client.get(note)?.props.x;
}

export function queued(own: Transaction): QueuedTransaction {
  return {
    transaction: own,
    base: { epoch, seq: 10 },
    createdAt: 0,
    texts: [],
    conditional: false,
    own: {},
  };
}
