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
  type SentTransaction,
  type TransactionResult,
} from '@zukumi/model';
import { isAssigneeProperty } from '@zukumi/model/service';
import { yjsTextMerger } from '@zukumi/model/text';
import type { BoardChanges, SavedTransaction } from './document-store.ts';
import type { BoardRules } from './guards.ts';

type AcceptedTransaction = Extract<AppliedTransaction, { readonly state: BoardState }>;

/** Transactions of one message, in the order they were made. */
export interface Submission {
  readonly actor: Id;
  readonly transactions: readonly SentTransaction[];
  /** Own writes of earlier transactions of the same message, if it is written in parts. */
  readonly chain?: ReadonlyMap<string, Seq>;
}

/** What the database knows about the submissions. All of it was read under the lock of the board. */
export interface Knowledge {
  readonly rights: ReadonlyMap<Id, Right>;
  readonly saved: ReadonlyMap<Id, SavedTransaction>;
  readonly deleted: ReadonlyMap<Id, BoardObject>;
  readonly deletedSeqs?: ReadonlyMap<Id, Seq>;
  readonly rulesFor: BoardRules['rulesFor'];
  readonly isUnnamed?: boolean;
  /** Changes made during these get no name, even if they arrive later. */
  readonly unnamedRounds?: ReadonlySet<Id>;
  /** Pictures of the board, at least the named ones. */
  readonly media: ReadonlySet<Id>;
  /** People with access to the board, at least the named ones. */
  readonly accounts: ReadonlySet<Id>;
  /** By object and field, joined with a slash. */
  readonly removedTexts: ReadonlyMap<string, TextField>;
  readonly objectLimit: number;
  /** Who has commented on an object, at least on those to be deleted unless discussed. */
  readonly commenters?: ReadonlyMap<Id, ReadonlySet<Id>>;
}

export interface AppliedSubmissions {
  readonly state: BoardState;
  readonly changes: BoardChanges;
  /** Results per submission. They end early where the time ran out. */
  readonly results: readonly TransactionResult[][];
  /** Own writes per submission, for the rest of it. */
  readonly chains: readonly ReadonlyMap<string, Seq>[];
  /** Who has made each new entry. Never stored. */
  readonly actors: ReadonlyMap<Seq, Id>;
  /** Entries that come late from a round without names, so nothing kept may name who made them. */
  readonly unnamed: ReadonlySet<Seq>;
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
  const run = new Run(before, knowledge);
  let isFirst = true;
  const chains: ReadonlyMap<string, Seq>[] = [];
  const results = submissions.map(({ actor, transactions, chain }) => {
    const ownWrites = new Map(chain);
    chains.push(ownWrites);
    const done: TransactionResult[] = [];
    for (const transaction of transactions) {
      if (!isFirst && !hasTime()) break;
      isFirst = false;
      done.push(run.apply(actor, transaction, ownWrites));
    }
    return done;
  });
  return { ...run.outcome(), results, chains };
}

/** What one transaction after the other has changed. */
class Run {
  private readonly knowledge: Knowledge;
  private state: BoardState;
  private readonly known: Map<Id, SavedTransaction>;
  private readonly deletedObjects: Map<Id, BoardObject>;
  private readonly deletedSeqs: Map<Id, Seq>;
  private readonly removedTexts: Map<string, TextField>;
  private readonly newlyRemoved = new Map<string, TextField>();
  private readonly added: SavedTransaction[] = [];
  private readonly actors = new Map<Seq, Id>();
  private readonly unnamed = new Set<Seq>();
  private readonly restored = new Set<Id>();
  private readonly deleted = new Map<Id, { object: BoardObject; seq: Seq }>();
  private readonly failures: { transaction: Id; error: unknown }[] = [];

  constructor(before: BoardState, knowledge: Knowledge) {
    this.knowledge = knowledge;
    this.state = before;
    this.known = new Map(knowledge.saved);
    this.deletedObjects = new Map(knowledge.deleted);
    this.deletedSeqs = new Map(knowledge.deletedSeqs);
    this.removedTexts = new Map(knowledge.removedTexts);
  }

  apply(actor: Id, transaction: SentTransaction, chain: Map<string, Seq>): TransactionResult {
    const repeated = this.known.get(transaction.id);
    if (repeated !== undefined) {
      extendChain(chain, repeated.entry);
      return repeated.result;
    }
    const applied = this.attempt(actor, transaction, chain);
    if ('state' in applied) {
      this.keep(transaction.id, applied);
      this.actors.set(applied.entry.seq, actor);
      // Also if the round is long over or unknown. Its maker was promised that nobody gets to know.
      if (transaction.unnamedBy !== undefined) this.unnamed.add(applied.entry.seq);
    }
    return applied.result;
  }

  outcome(): Omit<AppliedSubmissions, 'results' | 'chains'> {
    return {
      state: this.state,
      changes: {
        seq: this.state.seq,
        saved: this.added,
        restored: [...this.restored],
        deleted: [...this.deleted.values()],
        removedTexts: this.newlyRemoved,
      },
      actors: this.actors,
      unnamed: this.unnamed,
      failures: this.failures,
    };
  }

  private attempt(
    actor: Id,
    transaction: SentTransaction,
    chain: Map<string, Seq>,
  ): AppliedTransaction {
    const { rights, rulesFor, media, accounts, objectLimit } = this.knowledge;
    const isUnnamed = this.knowledge.isUnnamed === true || this.isLate(transaction);
    try {
      return applyTransaction(this.state, transaction, {
        ...{ actor, chain, isUnnamed, media, accounts, objectLimit },
        right: rights.get(actor) ?? 'none',
        text: yjsTextMerger,
        deleted: this.deletedObjects,
        deletedSeqs: this.deletedSeqs,
        rules: rulesFor(actor),
        // What names a round and still would get a name comes too late, and its writer has to decide.
        refusesNames: transaction.unnamedBy !== undefined,
        removedTexts: this.removedTexts,
        discussed: this.discussedByOthers(actor),
      });
    } catch (error) {
      this.failures.push({ transaction: transaction.id, error });
      return { result: { transaction: transaction.id, status: 'rejected', reason: 'invalid' } };
    }
  }

  private discussedByOthers(actor: Id): ReadonlySet<Id> {
    const objects = [...(this.knowledge.commenters ?? [])];
    return new Set(
      objects.flatMap(([id, people]) => ([...people].some((each) => each !== actor) ? [id] : [])),
    );
  }

  /** Whether it was made during a round without names that is over by now. */
  private isLate({ unnamedBy }: SentTransaction): boolean {
    const { isUnnamed = false, unnamedRounds } = this.knowledge;
    return !isUnnamed && unnamedBy !== undefined && unnamedRounds?.has(unnamedBy) === true;
  }

  private keep(transaction: Id, applied: AcceptedTransaction): void {
    const { entry, result } = applied;
    this.state = applied.state;
    this.known.set(transaction, { entry, result });
    this.added.push({ entry, result });
    for (const operation of entry.operations) {
      if (operation.op !== 'create') continue;
      const { id } = operation.object;
      if (this.deletedObjects.delete(id)) this.restored.add(id);
      this.deleted.delete(id);
    }
    for (const [place, text] of applied.removedTexts) {
      this.removedTexts.set(place, text);
      this.newlyRemoved.set(place, text);
    }
    for (const object of applied.deleted) {
      this.deletedObjects.set(object.id, object);
      this.deletedSeqs.set(object.id, entry.seq);
      this.deleted.set(object.id, { object, seq: entry.seq });
    }
  }
}

/** Ids whose deleted version is needed to create or restore objects. */
export function idsNeedingDeletedObjects(submissions: readonly Submission[]): Id[] {
  return submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap(({ op, object }) => (op === 'create' || op === 'restore' ? [object] : []));
}

/** Objects that only go if nobody else has commented on them. */
export function idsUnlessDiscussed(submissions: readonly Submission[]): Id[] {
  return submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap((each) =>
      each.op === 'delete' && each.unlessDiscussed === true ? [each.object] : [],
    );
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
      const id = idSchema.safeParse(Reflect.get(operation.props, property));
      return id.success ? [id.data] : [];
    });
}

/** Everybody the submissions make responsible for something. */
export function peopleGivenWork(submissions: readonly Submission[]): Id[] {
  const added = submissions
    .flatMap(({ transactions }) => transactions)
    .flatMap(({ operations }) => operations)
    .flatMap((operation) =>
      operation.op === 'create' || operation.op === 'set' ? Object.entries(operation.props) : [],
    )
    .filter(([name, value]) => isAssigneeProperty(name) && value !== null)
    .map(([name]) => idSchema.safeParse(name.slice(name.indexOf('/') + 1)));
  return [
    ...idsNamedAs('assignee', submissions),
    ...added.flatMap((id) => (id.success ? [id.data] : [])),
  ];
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
