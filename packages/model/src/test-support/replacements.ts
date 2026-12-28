import type { Id, Seq } from '../base.ts';
import { ownPropertyNames } from '../kinds/index.ts';
import { objectIdOf, type EntryOperation, type Transaction } from '../operations.ts';
import type { BoardSimulation } from '../testing.ts';
import type { Tab } from './tab.ts';
import type { World } from './world.ts';

interface Write {
  transaction: Id;
  seq: Seq;
}
interface Replacement extends Write {
  object: Id;
  isDeletion: boolean;
  previous: Write;
}

type WritingOperation = Exclude<EntryOperation, { op: 'delete' | 'arrange' }>;

/** What has been written up to a point of the course. */
interface Written {
  /** The last write of every property. */
  readonly last: Map<string, Write>;
  /** Every write of an object. */
  readonly work: Map<Id, Write[]>;
}

/** Its number, or what the person saw if the object had never been away. */
export function lastRestoration(
  board: BoardSimulation,
  { undone, submitted }: Pick<Tab, 'undone' | 'submitted'>,
  object: Id,
  repeated: Id,
): Seq {
  const order = [...submitted.keys()];
  const requests = order.slice(0, order.indexOf(repeated)).filter((id) => {
    const operations = submitted.get(id)?.operations ?? [];
    return (
      undone.has(id) && operations.some((each) => each.op === 'restore' && each.object === object)
    );
  });
  const saved = restorations(board).filter(({ transaction }) => requests.includes(transaction));
  return Math.max(0, ...requests.map((id) => undone.get(id) ?? 0), ...saved.map(({ seq }) => seq));
}

/**
 * Every saved write of a property together with the write before it, and every deletion together with
 * all the work on the object. Deleting and restoring an object writes none of its properties. What the
 * server adds to a transaction to keep references whole is left out.
 */
export function replacements({ board, tabs }: Pick<World, 'board' | 'tabs'>): Replacement[] {
  const requested = new Set(
    tabs.flatMap(({ submitted }) =>
      [...submitted.values()].flatMap((transaction) => requestedWrites(board, transaction)),
    ),
  );
  const written: Written = { last: new Map(), work: new Map() };
  const restored = new Set(restorations(board).map(({ transaction }) => transaction));
  return board.entries.flatMap(({ seq, transaction, operations }) =>
    operations.flatMap((operation): Replacement[] => {
      if (operation.op === 'create' && restored.has(transaction)) return [];
      if (operation.op === 'arrange') return [];
      const write: Write = { transaction, seq };
      if (operation.op !== 'delete') return replacedBy(operation, write, requested, written);
      const { object } = operation;
      const before = written.work.get(object) ?? [];
      return before.map((previous) => ({ ...write, object, isDeletion: true, previous }));
    }),
  );
}

/** The properties a transaction has asked for and got. */
function requestedWrites(board: BoardSimulation, { id, operations }: Transaction): string[] {
  const overruled = board.results.get(id)?.overruled ?? [];
  return operations.flatMap((operation) => {
    if (operation.op !== 'set') return [];
    const late = overruled.filter(({ object }) => object === operation.object);
    return Object.keys(operation.props)
      .filter((name) => !late.some(({ props }) => props?.includes(name) === true))
      .map((name) => `${id}/${operation.object}/${name}`);
  });
}

/** Notes the write as well. */
function replacedBy(
  operation: WritingOperation,
  write: Write,
  requested: ReadonlySet<string>,
  { last, work }: Written,
): Replacement[] {
  const object = objectIdOf(operation);
  work.set(object, [...(work.get(object) ?? []), write]);
  const keys = writtenNames(operation).map((name) => `${object}/${name}`);
  const replaced = keys
    .filter((key) =>
      operation.op === 'convert'
        ? key.endsWith('/kind')
        : requested.has(`${write.transaction}/${key}`),
    )
    .flatMap((key) => last.get(key) ?? []);
  for (const key of keys) last.set(key, write);
  if (operation.op !== 'set' && operation.op !== 'convert') return [];
  return replaced.map((previous) => ({ ...write, object, isDeletion: false, previous }));
}

function restorations({ entries }: BoardSimulation): (Write & { object: Id })[] {
  const seen = new Set<Id>();
  return entries.flatMap(({ seq, transaction, operations }) =>
    operations.flatMap((operation) => {
      if (operation.op !== 'create') return [];
      const object = operation.object.id;
      if (seen.has(object)) return [{ transaction, seq, object }];
      seen.add(object);
      return [];
    }),
  );
}

function writtenNames(operation: WritingOperation): string[] {
  switch (operation.op) {
    case 'create':
      return [...Object.keys(operation.object.props), 'text:text', 'kind'];
    case 'set':
      return Object.keys(operation.props);
    case 'text':
      return [`text:${operation.field}`];
    case 'convert':
      return ['kind', ...ownPropertyNames(operation.kind)];
    case 'replace':
      return Object.keys(operation.object.props).filter((name) => name.includes('/'));
  }
}
