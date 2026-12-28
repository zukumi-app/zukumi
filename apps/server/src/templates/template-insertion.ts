import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  can,
  copyObjects,
  limits,
  type BoardObject,
  type BoardState,
  type Id,
  type Language,
} from '@zukumi/model';
import {
  outerArea,
  placeBeside,
  withoutProtection,
  type AgendaStep,
  type InsertedTemplate,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import { copiedAgenda } from '../copies/copied-agenda.ts';
import { writableObjects } from '../copies/writable-objects.ts';
import type { Database } from '../database/database.ts';
import type { ServerDecision } from '../document/board-copy.ts';
import { objectLimitOf, savedTransactions } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import type { AddPictures } from '../media/media.ts';
import { markFromTemplate } from '../object-info/record-marks.ts';
import { incognitoMode, refuseDuringRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import { countWorkshopChange, replaceSteps, stepsOf } from '../workshop/workshop-store.ts';
import { needsOf } from '../needs.ts';

export interface TemplateContent {
  /** From bottom to top. */
  readonly objects: readonly BoardObject[];
  /** They lead to frames among the objects. */
  readonly steps: readonly AgendaStep[];
  /** Whether objects could be assigned to people where it comes from. */
  readonly allowsAssigning?: boolean;
  /** Whether a note among them may never lead to whoever has written it. */
  readonly hasAnonymous?: boolean;
}

interface Insertion {
  readonly inserted: InsertedTemplate;
  /** Of the workshop, if it has changed. */
  readonly version: number | null;
  /** Of the board, if its settings have changed. */
  readonly boardVersion: number | null;
}

/** Copies the images of a content to the board, and removes them again if the insertion fails. */
type WithImages = <T>(
  insert: (add: AddPictures) => Promise<T>,
  images: ReadonlyMap<Id, Id>,
) => Promise<T>;

/** Built-in templates have none. */
const withoutImages: WithImages = (insert) => insert(() => Promise.resolve());

export interface WantedInsertion {
  readonly key: Id;
  readonly contentIn: (language: Language) => TemplateContent;
  /** Without it, the content must not have images. */
  readonly withImages?: WithImages;
}

interface Prepared {
  readonly board: Id;
  readonly session: Session;
  readonly key: Id;
  readonly content: TemplateContent;
  readonly objects: readonly BoardObject[];
  readonly steps: readonly AgendaStep[];
}

/** What is only there under the lock of the board. */
interface Moment {
  readonly state: BoardState;
  readonly transaction: Database;
  readonly addImages: AddPictures;
}

interface TemplateInsertionNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly moderation: Moderation;
  readonly bus: Bus;
}
export const templateInsertionNeeds = needsOf<TemplateInsertionNeeds>('TemplateInsertion', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  moderation: Moderation,
  bus: Bus,
});

/** Puts prepared contents next to those of a board. */
@Injectable()
export class TemplateInsertion {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly moderation: Moderation;
  private readonly bus: Bus;

  constructor(
    @templateInsertionNeeds.injected
    { database, clock, access, documents, moderation, bus }: TemplateInsertionNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.moderation = moderation;
    this.bus = bus;
  }

  /** Repeated with the same key, it only answers once more. */
  async insert(
    board: Id,
    session: Session,
    { key, contentIn, withImages = withoutImages }: WantedInsertion,
  ): Promise<InsertedTemplate> {
    const person = session.person.id;
    await this.access.require(board, person, 'edit_objects');
    // Asked again below. A repeated request must not fail because the storage has run full since.
    const known = await insertedBefore(this.database, board, key);
    if (known !== null) return known;
    const content = contentIn(await languageOf(this.database, board));
    const copy = copyObjects(content.objects, { newId: randomUUID, people: 'left_out' });
    // Takes its time, so it happens before others have to wait for the board.
    const objects = await writableObjects(copy.objects);
    const steps = copiedAgenda(content.steps, copy.ids);
    // Asked again below. Files are only copied for contents the board can take right now.
    const present = await this.documents.read(board, ({ objects: shown }) => shown.size);
    await this.refuseWhenClosed(this.database, board, present + objects.length);
    const prepared = { board, session, key, content, objects, steps };
    const insertWith = (addImages: AddPictures) =>
      this.documents.change<Insertion>(board, (state, transaction) =>
        this.decide(prepared, { state, transaction, addImages }),
      );
    const { inserted, version, boardVersion } = await withImages(insertWith, copy.images);
    if (version !== null) this.moderation.announce(board, version);
    if (boardVersion !== null)
      this.bus.tellBoard(board, { type: 'changed', version: boardVersion });
    return inserted;
  }

  private async decide(
    { board, session, key, content, objects, steps }: Prepared,
    { state, transaction, addImages }: Moment,
  ): Promise<ServerDecision<Insertion>> {
    const { id: person } = session.person;
    const right = await this.access.require(board, person, 'edit_objects', transaction);
    const earlier = await insertedBefore(transaction, board, key);
    if (earlier !== null) {
      return { operations: [], result: { inserted: earlier, version: null, boardVersion: null } };
    }
    await this.refuseWhenClosed(transaction, board, state.objects.size + objects.length);
    const placed = placeBeside(state, can(right, 'protect') ? objects : withoutProtection(objects));
    await addImages(transaction);
    const version = await this.addSteps(board, session, steps, transaction);
    // Whoever starts with a template gets a board like the one it comes from.
    const isStart = state.seq === 0 && can(right, 'change_settings');
    const boardVersion =
      isStart && content.allowsAssigning === true ? await allowAssigning(transaction, board) : null;
    await this.mark(transaction, board, content, placed);
    return {
      operations: placed.map((object) => ({ op: 'put', object })),
      transaction: key,
      result: { inserted: describe(placed, version !== null), version, boardVersion },
    };
  }

  /**
   * Without the mark, nobody is ever named for a note among them. The one who corrects it later is
   * likely the one who has written it, in the template or right now in Incognito.
   */
  private async mark(
    transaction: Database,
    board: Id,
    { hasAnonymous }: TemplateContent,
    placed: readonly BoardObject[],
  ): Promise<void> {
    if (hasAnonymous === true) return;
    if ((await incognitoMode(transaction, board, this.clock.now())) !== null) return;
    await markFromTemplate(
      transaction,
      board,
      placed.map(({ id }) => id),
    );
  }

  private async refuseWhenClosed(database: Database, board: Id, objects: number): Promise<void> {
    // Its notes would be open ones, while everybody else can only write hidden ones.
    await refuseDuringRound(database, board, this.clock.now());
    if (objects > (await objectLimitOf(database, board))) {
      throw new ProblemException('quota_exceeded');
    }
  }

  /** Behind the steps there are. `null` if the person may not moderate or there is no room. */
  private async addSteps(
    board: Id,
    session: Session,
    steps: readonly AgendaStep[],
    transaction: Database,
  ): Promise<number | null> {
    if (steps.length === 0) return null;
    if (!(await this.moderation.mayModerate(board, session, transaction))) return null;
    const known = await stepsOf(transaction, board);
    if (known.length + steps.length > limits.agendaSteps) return null;
    await replaceSteps(transaction, board, [...known, ...steps]);
    return countWorkshopChange(transaction, board);
  }
}

async function insertedBefore(
  database: Database,
  board: Id,
  key: Id,
): Promise<InsertedTemplate | null> {
  const saved = (await savedTransactions(database, board, [key])).get(key);
  if (saved === undefined) return null;
  const objects = saved.entry.operations.flatMap((each) =>
    each.op === 'create' ? [each.object] : [],
  );
  // Somebody has used the key for another change.
  if (objects.length === 0) throw new ProblemException('id_taken');
  const frames = new Set(objects.map(({ id }) => id));
  const steps = await stepsOf(database, board);
  return describe(
    objects,
    steps.some(({ frame }) => frame !== null && frames.has(frame)),
  );
}

function describe(objects: readonly BoardObject[], hasAgenda: boolean): InsertedTemplate {
  return { objects: objects.map(({ id }) => id), area: outerArea(objects), hasAgenda };
}

async function allowAssigning(transaction: Database, board: Id): Promise<number> {
  const { version } = await transaction
    .updateTable('board')
    .set((builder) => ({ allows_assigning: true, version: builder('version', '+', 1) }))
    .where('id', '=', board)
    .returning('version')
    .executeTakeFirstOrThrow();
  return version;
}

async function languageOf(database: Database, board: Id): Promise<Language> {
  const { language } = await database
    .selectFrom('board')
    .select('language')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  return language;
}
