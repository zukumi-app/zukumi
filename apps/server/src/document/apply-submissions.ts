import {
  applyTransaction,
  extendChain,
  idSchema,
  type AppliedTransaction,
  type BoardObject,
  type BoardState,
  type Id,
  type Right,
  type Seq,
  type TextField,
  type Transaction,
  type TransactionResult,
} from '@zukumi/model';
import { yjsTextMerger } from '@zukumi/model/text';
import type { BoardChanges, SavedTransaction } from './document-store.ts';
import type { BoardRules } from './guards.ts';

/** Transactions of one message, in the order they were made. */
export interface Submission {
  readonly actor: Id;
  readonly transactions: readonly Transaction[];
  /** Own writes of earlier transactions of the same message, if it is written in parts. */
  readonly chain?: ReadonlyMap<string, Seq>;
}

/** What the database knows about the submissions. All of it was read under the lock of the board. */
export interface Knowledge {
  readonly rights: ReadonlyMap<Id, Right>;
  readonly saved: ReadonlyMap<Id, SavedTransaction>;
  readonly deleted: ReadonlyMap<Id, BoardObject>;
  readonly rulesFor: BoardRules['rulesFor'];
  readonly isUnnamed?: boolean;
  /** Pictures of the board, at least the named ones. */
  readonly media: ReadonlySet<Id>;
  /** People with access to the board, at least the named ones. */
  readonly accounts: ReadonlySet<Id>;
  /** By object and field, joined with a slash. */
  readonly removedTexts: ReadonlyMap<string, TextField>;
  readonly objectLimit: number;
}

export interface AppliedSubmissions {
  readonly state: BoardState;
  readonly changes: BoardChanges;
  /** Results per submission. They end early where the time ran out. */
  readonly results: readonly TransactionResult[][];
  /** Own writes per submission, for the rest of it. */
  readonly chains: readonly ReadonlyMap<string, Seq>[];
  /** Who has made each new entry. It is never stored. */
  readonly actors: ReadonlyMap<Seq, Id>;
  /** Transactions refused because of a mistake on this side, which somebody has to hear about. */
  readonly failures: readonly { readonly transaction: Id; readonly error: unknown }[];
}

/**
 * Applies submissions one after the other, at least one transaction and more while there is time. A
 * refused transaction does not affect any other, not even one that cannot be applied at all.
 */
export function applySubmissions(
  before: BoardState,
  submissions: readonly Submission[],
  knowledge: Knowledge,
  hasTime: () => boolean = () => true,
): AppliedSubmissions {
  const known = new Map(knowledge.saved);
  const deletedObjects = new Map(knowledge.deleted);
  const removedTexts = new Map(knowledge.removedTexts);
  const newlyRemoved = new Map<string, TextField>();
  const added: SavedTransaction[] = [];
  const actors = new Map<Seq, Id>();
  const restored = new Set<Id>();
  const deleted = new Map<Id, { object: BoardObject; seq: Seq }>();
  const failures: { transaction: Id; error: unknown }[] = [];
  let state = before;

  const attempt = (...input: Parameters<typeof applyTransaction>): AppliedTransaction => {
    try {
      return applyTransaction(...input);
    } catch (error) {
      const [, { id: transaction }] = input;
      failures.push({ transaction, error });
      return { result: { transaction, status: 'rejected', reason: 'invalid' } };
    }
  };

  const apply = (
    actor: Id,
    transaction: Transaction,
    chain: Map<string, Seq>,
  ): TransactionResult => {
    const repeated = known.get(transaction.id);
    if (repeated !== undefined) {
      extendChain(chain, repeated.entry);
      return repeated.result;
    }
    const applied = attempt(state, transaction, {
      right: knowledge.rights.get(actor) ?? 'none',
      actor,
      text: yjsTextMerger,
      deleted: deletedObjects,
      chain,
      rules: knowledge.rulesFor(actor),
      isUnnamed: knowledge.isUnnamed ?? false,
      media: knowledge.media,
      accounts: knowledge.accounts,
      removedTexts,
      objectLimit: knowledge.objectLimit,
    });
    if (!('state' in applied)) return applied.result;

    const { entry, result } = applied;
    state = applied.state;
    known.set(transaction.id, { entry, result });
    added.push({ entry, result });
    actors.set(entry.seq, actor);
    for (const operation of entry.operations) {
      if (operation.op !== 'create') continue;
      if (deletedObjects.delete(operation.object.id)) restored.add(operation.object.id);
      deleted.delete(operation.object.id);
    }
    for (const [place, text] of applied.removedTexts) {
      removedTexts.set(place, text);
      newlyRemoved.set(place, text);
    }
    for (const object of applied.deleted) {
      deletedObjects.set(object.id, object);
      deleted.set(object.id, { object, seq: entry.seq });
    }
    return result;
  };

  let isFirst = true;
  const chains: ReadonlyMap<string, Seq>[] = [];
  const results = submissions.map(({ actor, transactions, chain }) => {
    const ownWrites = new Map(chain);
    chains.push(ownWrites);
    const done: TransactionResult[] = [];
    for (const transaction of transactions) {
      if (!isFirst && !hasTime()) break;
      isFirst = false;
      done.push(apply(actor, transaction, ownWrites));
    }
    return done;
  });

  return {
    state,
    changes: {
      seq: state.seq,
      saved: added,
      restored: [...restored],
      deleted: [...deleted.values()],
      removedTexts: newlyRemoved,
    },
    results,
    chains,
    actors,
    failures,
  };
}

/** Ids whose deleted version is needed to create or restore objects. */
export function idsNeedingDeletedObjects(submissions: readonly Submission[]): Id[] {
  return submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap(({ op, object }) => (op === 'create' || op === 'restore' ? [object] : []));
}

/** Ids that the submissions write into a property, for example the picture an object shows. */
export function idsNamedAs(
  property: 'media' | 'assignee' | 'person',
  submissions: readonly Submission[],
): Id[] {
  return submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap((operation) => {
      if (operation.op !== 'create' && operation.op !== 'set') return [];
      const id = idSchema.safeParse((operation.props as Record<string, unknown>)[property]);
      return id.success ? [id.data] : [];
    });
}

/** Objects that get entries such as rows, which can bring their texts back. */
export function idsGettingEntries(submissions: readonly Submission[]): Id[] {
  return submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap((operation) =>
      operation.op === 'set' &&
      Object.entries(operation.props).some(([name, value]) => name.includes('/') && value !== null)
        ? [operation.object]
        : [],
    );
}
