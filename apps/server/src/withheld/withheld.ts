import { Injectable } from '@nestjs/common';
import {
  can,
  completeObject,
  isVeiled,
  picturesIn,
  releaseContents,
  withholdContents,
  withholdObject,
  type BoardObject,
  type BoardState,
  type Id,
  type ServerOperation,
  type WithheldContents,
  type WithheldList,
  type Withholding,
} from '@zukumi/model';
import { peopleNamedBy, type PersonRef } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import type { Decide, ServerDecision } from '../document/board-copy.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { countTalkChange } from '../talk/comment-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { isVoteIn } from '../votes/votes.ts';
import { Moderation } from '../workshop/moderation.ts';
import { countWorkshopChange } from '../workshop/workshop-store.ts';
import { WithheldParts } from './withheld-parts.ts';
import {
  deletePart,
  insertPart,
  objectsByPart,
  objectsOf,
  withheldAmong,
  withheldIds,
  type NewPart,
  type StoredPart,
} from './withheld-store.ts';
import { needsOf } from '../needs.ts';

type Decision = Omit<ServerDecision<unknown>, 'result'>;

/** Time for every browser to receive the contents, so that all of them show it at once. */
const showingDelayMs = 1_000;

interface WithheldNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly bus: Bus;
  readonly documents: Documents;
  readonly moderation: Moderation;
  readonly parts: WithheldParts;
}
export const withheldNeeds = needsOf<WithheldNeeds>('Withheld', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  bus: Bus,
  documents: Documents,
  moderation: Moderation,
  parts: WithheldParts,
});

/**
 * Prepared contents that nobody else may see yet. They are no part of the document meanwhile, so
 * nothing that reads the document can give them away.
 */
@Injectable()
export class Withheld {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly bus: Bus;
  private readonly documents: Documents;
  private readonly moderation: Moderation;
  private readonly parts: WithheldParts;

  constructor(
    @withheldNeeds.injected
    { database, clock, access, bus, documents, moderation, parts }: WithheldNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.bus = bus;
    this.documents = documents;
    this.moderation = moderation;
    this.parts = parts;
  }

  /** The contents of a frame, for everybody who may moderate. Hiding them twice changes nothing. */
  async hideContents(board: Id, session: Session, frame: Id): Promise<void> {
    await this.change(board, session, async (state, transaction) => {
      await this.moderation.requireModerating(board, session, transaction);
      const object = state.objects.get(frame);
      if (object?.kind !== 'frame') throw new ProblemException('not_found');
      if (isVeiled(object)) return null;
      const withholding = withholdContents(state, object);
      await this.requireChanging(board, session, [object, ...withholding.objects], transaction);
      const inside = withholding.objects.map(({ id }) => id);
      await this.refuseDuringVote(transaction, board, [...inside, ...withHolders(state, object)]);
      const part = { id: frame, type: 'frame', hiddenBy: session.person.id } as const;
      return this.takeOut(board, state, { part, withholding, transaction });
    });
  }

  /** For whoever has hidden the contents and for people with full access. */
  async showContents(board: Id, session: Session, frame: Id): Promise<void> {
    await this.change(board, session, async (state, transaction) => {
      const object = state.objects.get(frame);
      if (object !== undefined && !isVeiled(object)) {
        if (object.kind === 'frame') return null;
        throw new ProblemException('not_found');
      }
      return this.bringBack(board, session, {
        state,
        part: { id: frame, type: 'frame' },
        transaction,
      });
    });
  }

  /** A single object, for example after a report. */
  async hideObject(board: Id, session: Session, id: Id): Promise<void> {
    await this.change(board, session, async (state, transaction) => {
      await this.moderation.requireModerating(board, session, transaction);
      const object = state.objects.get(id);
      if (object === undefined) throw new ProblemException('not_found');
      const withholding = withholdObject(state, object);
      await this.requireChanging(board, session, withholding.objects, transaction);
      // Without the frame, nothing on the board would say any more that its contents are hidden.
      if (withholding.objects.some(isVeiled)) throw new ProblemException('contents_hidden');
      // A note in the frame of a vote may go, but not the frame itself.
      const inside = withholding.objects.map((each) => each.id);
      await this.refuseDuringVote(transaction, board, inside);
      const part = { id, type: 'object', hiddenBy: session.person.id } as const;
      return this.takeOut(board, state, { part, withholding, transaction });
    });
  }

  async showObject(board: Id, session: Session, id: Id): Promise<void> {
    await this.change(board, session, (state, transaction) =>
      this.bringBack(board, session, { state, part: { id, type: 'object' }, transaction }),
    );
  }

  /** The only way to the contents. Reads them at the same moment as the right to see them. */
  async list(board: Id, session: Session): Promise<WithheldList> {
    const { stored, hidden, contents } = await this.database
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (transaction) => {
        await this.access.require(board, session.person.id, 'view', transaction);
        const seen = await this.parts.for(board, session, transaction);
        const ids = seen.map(({ id }) => id);
        const objects = await objectsByPart(transaction, board, ids);
        const isNothing = seen.length === 0;
        const all = isNothing ? new Set<Id>() : await withheldIds(transaction, board);
        return { stored: seen, hidden: all, contents: objects };
      });
    const people = await this.peopleOf(stored);
    const parts: WithheldContents[] = [];
    for (const { id, type, hidden_by: hider } of stored) {
      const objects = (contents.get(id) ?? []).map(completeObject);
      // Somebody else has hidden the frame around it, and without the frame nothing fits together.
      if (hidden.has(holderOf({ id, type }, objects) ?? '')) continue;
      for (const object of objects) hidden.delete(object.id);
      const hiddenBy = people.get(hider)?.ref ?? null;
      parts.push({ id, type, hiddenBy, objects });
    }
    return { parts, people: await this.namesIn(parts) };
  }

  private async refuseDuringVote(
    transaction: Database,
    board: Id,
    frames: readonly Id[],
  ): Promise<void> {
    if (await isVoteIn(transaction, board, new Set(frames), this.clock.now())) {
      throw new ProblemException('vote_running');
    }
  }

  /** Whatever is protected only changes with full access, and so does whether others see it. */
  private async requireChanging(
    board: Id,
    { person }: Session,
    objects: readonly BoardObject[],
    transaction: Database,
  ): Promise<void> {
    if (!objects.some(({ props }) => props.protected)) return;
    const right = await this.access.rightFor(board, person.id, transaction);
    if (!can(right, 'protect')) throw new ProblemException('forbidden');
  }

  private async takeOut(
    board: Id,
    state: BoardState,
    {
      part,
      withholding: { operations, ...contents },
      transaction,
    }: {
      readonly part: Pick<NewPart, 'id' | 'type' | 'hiddenBy'>;
      readonly withholding: Withholding;
      readonly transaction: Database;
    },
  ): Promise<Decision> {
    // The reveal would put open notes where everything is hidden.
    await refuseDuringRound(transaction, board, this.clock.now());
    const withheld = new Set(contents.objects.map(({ id }) => id));
    const others = [...state.objects.values()].filter(({ id }) => !withheld.has(id));
    const shown = new Set(others.flatMap(picturesIn));
    const pictures = new Set(contents.objects.flatMap(picturesIn));
    const secret = [...pictures].filter((picture) => !shown.has(picture));
    const seq = state.seq + 1;
    await insertPart(transaction, board, { ...part, ...contents, seq, secretPictures: secret });
    return { operations, withheld };
  }

  private async bringBack(
    board: Id,
    session: Session,
    {
      state,
      part: { id, type },
      transaction,
    }: {
      readonly state: BoardState;
      readonly part: Pick<StoredPart, 'id' | 'type'>;
      readonly transaction: Database;
    },
  ): Promise<Decision> {
    const parts = await this.parts.for(board, session, transaction);
    const part = parts.find((each) => each.id === id && each.type === type);
    if (part === undefined) {
      throw new ProblemException(state.objects.has(id) ? 'forbidden' : 'not_found');
    }
    const objects = await this.completeObjectsOf(transaction, board, id);
    const holding = type === 'frame' ? (state.objects.get(id) ?? []) : [];
    await this.requireChanging(board, session, objects.concat(holding), transaction);
    const holder = holderOf({ id, type }, objects);
    // The frame around it has been hidden since, so everything in it has to wait for that one.
    if (
      holder !== null &&
      ((await withheldAmong(transaction, board, [holder])).size > 0 ||
        (type === 'object' && isVeiled(state.objects.get(holder))))
    ) {
      throw new ProblemException('contents_hidden');
    }
    await deletePart(transaction, board, id);
    const frame = type === 'frame' ? id : null;
    return {
      operations: releaseContents(state, { objects, detached: part.detached }, frame),
      shownAt: new Date(this.clock.now().getTime() + showingDelayMs),
    };
  }

  private async completeObjectsOf(database: Database, board: Id, part: Id): Promise<BoardObject[]> {
    return (await objectsOf(database, board, part)).map(completeObject);
  }

  private peopleOf(parts: readonly StoredPart[]) {
    const hiders = parts.map(({ hidden_by: hider }) => hider);
    return knownPeople(this.database, [...new Set(hiders)], this.clock.now());
  }

  /** The list of people on the board only names those the document knows. */
  private async namesIn(parts: readonly WithheldContents[]): Promise<PersonRef[]> {
    const named = new Set(parts.flatMap(({ objects }) => objects.flatMap(peopleNamedBy)));
    const known = await knownPeople(this.database, [...named], this.clock.now());
    return [...known.values()].map(({ ref }) => ref);
  }

  /**
   * Everybody also reads the workshop again, because results name objects, and hears how many
   * notifications are left.
   */
  private async change(
    board: Id,
    { person }: Session,
    decide: (...input: Parameters<Decide<unknown>>) => Promise<Decision | null>,
  ): Promise<void> {
    // Nobody can make the server load a board they may not see.
    await this.access.require(board, person.id, 'view');
    const versions = await this.documents.change(board, async (state, transaction, isHeld) => {
      await this.access.require(board, person.id, 'view', transaction);
      const decision = await decide(state, transaction, isHeld);
      if (decision === null) return { operations: [], result: null };
      // A moment ago somebody has shown them, and not everybody knows about them yet.
      if (decision.operations.some((operation) => isHeld(idOf(operation)))) {
        throw new ProblemException('contents_hidden');
      }
      const workshop = await countWorkshopChange(transaction, board);
      const talk = await countTalkChange(transaction, board);
      return { ...decision, result: { workshop, talk } };
    });
    if (versions === null) return;
    this.moderation.announce(board, versions.workshop);
    this.bus.tellBoard(board, { type: 'talk', version: versions.talk });
    this.bus.tellBoard(board, { type: 'withheld' });
    await this.documents.renewSnapshot(board);
  }
}

/** What the part lies in: the hidden frame itself, or whatever holds the single object. */
function holderOf(
  { id, type }: Pick<StoredPart, 'id' | 'type'>,
  objects: readonly BoardObject[],
): Id | null {
  if (type === 'frame') return id;
  return objects.find((object) => object.id === id)?.props.parent ?? null;
}

function idOf(operation: ServerOperation): Id {
  return operation.op === 'put' ? operation.object.id : operation.object;
}

/** The object and everything it lies in. */
function withHolders({ objects }: BoardState, object: BoardObject): Id[] {
  const ids: Id[] = [];
  for (
    let current: BoardObject | undefined = object;
    current !== undefined;
    current = objects.get(current.props.parent ?? '')
  ) {
    ids.push(current.id);
  }
  return ids;
}
