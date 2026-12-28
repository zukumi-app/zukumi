import { Injectable } from '@nestjs/common';
import {
  can,
  frameFinder,
  isSameValue,
  limits,
  noteSize,
  sheetOperations,
  type BoardState,
  type Id,
  type Point,
  type ServerMessage,
} from '@zukumi/model';
import type { HiddenNote, HiddenNoteDraft, HiddenResult } from '@zukumi/model/service';
import { sql } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
import type { ServerDecision } from '../document/board-copy.ts';
import { formerIds, objectLimitOf } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import { countWorkshopChange } from '../workshop/workshop-store.ts';
import { sentText } from './fresh-text.ts';
import { ownerIn } from './owner.ts';
import { areaOf, type StoredRound } from './round-store.ts';
import { Inject } from '../inject.ts';

type RoundProgress = Extract<ServerMessage, { type: 'round_progress' }>;

interface Saving {
  readonly draft: HiddenNoteDraft;
  readonly isOnBoard: boolean;
  /** Without the sheets that stand for hidden notes. */
  readonly openObjects: number;
  readonly transaction: Database;
}

interface Checked {
  readonly round: StoredRound;
  readonly owner: Buffer;
}

/** Notes only their writer may read. Nothing else in the server reads their contents. */
@Injectable()
export class HiddenNotes {
  private readonly database: Database;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly moderation: Moderation;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
    @Inject(Moderation) moderation: Moderation,
  ) {
    this.database = database;
    this.access = access;
    this.documents = documents;
    this.moderation = moderation;
  }

  /**
   * Looks at the right and the round before the text is built, because that is the most work somebody
   * can cause.
   */
  async save(board: Id, session: Session, draft: HiddenNoteDraft): Promise<HiddenResult> {
    const [mayWrite, known] = await Promise.all([
      this.mayWrite(board, session.person.id),
      this.compare(board, draft),
    ]);
    if (!mayWrite) return refused(draft, 'forbidden');
    if (known === null) return refused(draft, 'round_over');
    const text = draft.content === null ? null : sentText(draft.id, draft.content);
    if (text !== null && !text.ok) return refused(draft, text.reason);
    const note = { ...draft, content: text === null ? null : text.field.content };
    const { isNew, concernsBoard } = known;
    if (concernsBoard) {
      return this.documents.change(board, (state, transaction) =>
        this.saveWithSheet(board, session, { draft: note, state, transaction }),
      );
    }
    const isOnBoard = isNew && (await this.documents.existing(board, [note.id])).has(note.id);
    // Without sheets every object is an open one.
    const openObjects = await this.documents.sizeOf(board);
    return this.database
      .transaction()
      .execute((transaction) =>
        this.saveAlone(board, session, { draft: note, isOnBoard, openObjects, transaction }),
      );
  }

  /** Notes of the round that belong to the session, or in rounds with names to the person. */
  async ownOf(round: StoredRound, session: Session): Promise<HiddenNote[]> {
    const rows = await this.database
      .selectFrom('hidden_note')
      .selectAll()
      .where('round_id', '=', round.id)
      .where('owner', '=', ownerIn(round, session))
      .where('content', 'is not', null)
      .execute();
    if (rows.length === 0) return [];
    const frameOf = await this.frameFinder(round);
    return rows.map(({ id, version, place, look, content }) => ({
      ...{ round: round.id, id, version, place, look, content },
      frame: frameOf({ place, look }),
    }));
  }

  async isDone(round: StoredRound, { person }: Session): Promise<boolean> {
    const row = await this.database
      .selectFrom('round_done')
      .select('person_id')
      .where('round_id', '=', round.id)
      .where('person_id', '=', person.id)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Numbers for everybody. `present` are the people who are on the board right now. */
  async progressOf(round: StoredRound, present: readonly Id[]): Promise<RoundProgress> {
    const rows = await this.database
      .selectFrom('hidden_note')
      .select(['place', 'look'])
      .where('round_id', '=', round.id)
      .where('content', 'is not', null)
      .execute();
    const counts = Map.groupBy(rows, await this.frameFinder(round));
    const rights = await this.access.rightsOf(round.board_id, [...new Set(present)]);
    const writers = [...rights].filter(
      ([, { right, isVisit }]) => can(right, 'edit_objects') && !isVisit,
    );
    const reports = await this.database
      .selectFrom('round_done')
      .select('person_id')
      .where('round_id', '=', round.id)
      .execute();
    const reported = new Set(reports.map((row) => row.person_id));
    return {
      type: 'round_progress',
      round: round.id,
      notes: [...counts].map(([frame, notes]) => ({ frame, count: notes.length })),
      done: writers.filter(([person]) => reported.has(person)).length,
      total: writers.length,
    };
  }

  /** The administration may be there for a while after giving a reason, but takes no part in a round. */
  private async mayWrite(
    board: Id,
    person: Id,
    database: Database = this.database,
  ): Promise<boolean> {
    const current = (await this.access.rightsOf(board, [person], database)).get(person);
    return current !== undefined && can(current.right, 'edit_objects') && !current.isVisit;
  }

  private frameFinder(round: StoredRound): Promise<ReturnType<typeof frameFinder>> {
    return this.documents.read(round.board_id, ({ objects }) =>
      frameFinder(objects, areaOf(round)),
    );
  }

  /**
   * Only a sheet that appears, disappears or moves concerns the board. Changed text never does.
   * `null` without a round on this board that still waits for its reveal.
   */
  private async compare(
    board: Id,
    { round, id, place, look, content }: HiddenNoteDraft,
  ): Promise<{ readonly isNew: boolean; readonly concernsBoard: boolean } | null> {
    const row = await this.database
      .selectFrom('round')
      .leftJoin('hidden_note as note', (join) =>
        join.onRef('note.round_id', '=', 'round.id').on('note.id', '=', id),
      )
      .select(['round.others', 'note.id', 'note.place', 'note.look', 'note.content'])
      .where('round.id', '=', round)
      .where('round.board_id', '=', board)
      .where('round.shown_at', 'is', null)
      .executeTakeFirst();
    if (row === undefined) return null;
    const isNew = row.id === null;
    if (row.others !== 'sheets') return { isNew, concernsBoard: false };
    const concernsBoard =
      content === null || row.content === null
        ? content !== row.content
        : !isSameValue(row.place, place) || !isSameValue(row.look, look);
    return { isNew, concernsBoard };
  }

  private async saveAlone(
    board: Id,
    session: Session,
    { draft, isOnBoard, openObjects, transaction }: Saving,
  ): Promise<HiddenResult> {
    const checked = await this.check(board, session, {
      draft,
      isOnBoard,
      openObjects,
      transaction,
    });
    if (!('round' in checked)) return checked;
    // Whoever writes sees the open objects and finds a free place, so this only keeps it inside.
    return store(checked, draft, placeWithin(checked.round.rect, draft), transaction);
  }

  private async saveWithSheet(
    board: Id,
    session: Session,
    {
      draft,
      state,
      transaction,
    }: {
      readonly draft: HiddenNoteDraft;
      readonly state: BoardState;
      readonly transaction: Database;
    },
  ): Promise<ServerDecision<HiddenResult>> {
    const { id } = draft;
    const isOnBoard = state.objects.has(id);
    const openObjects = countOpen(state);
    const checked = await this.check(board, session, {
      draft,
      isOnBoard,
      openObjects,
      transaction,
    });
    if (!('round' in checked)) return { operations: [], result: checked };
    const { round } = checked;
    if (draft.content === null) {
      const hasSheet = state.objects.get(id)?.kind === 'hidden_sheet';
      return {
        operations: hasSheet ? [{ op: 'delete', object: id }] : [],
        result: await store(checked, draft, draft.place, transaction),
      };
    }
    const { operations, area, place } = sheetOperations(state, areaOf(round), draft);
    // The whole board does not grow.
    if (area.rect !== null && !isSameValue(round.rect, area.rect)) {
      await transaction
        .updateTable('round')
        .set({ rect: JSON.stringify(area.rect) })
        .where('id', '=', round.id)
        .execute();
      const version = await countWorkshopChange(transaction, board);
      return {
        operations,
        result: await store(checked, draft, place, transaction),
        onShownHere: () => {
          this.moderation.announce(board, version);
        },
      };
    }
    return { operations, result: await store(checked, draft, place, transaction) };
  }

  /**
   * Whoever gets the round here is done before it can be revealed. A new note must not have the id of
   * an object, because it would take its place.
   */
  private async check(
    board: Id,
    session: Session,
    { draft, isOnBoard, openObjects, transaction }: Saving,
  ): Promise<Checked | HiddenResult> {
    const round = await transaction
      .selectFrom('round')
      .selectAll()
      .where('id', '=', draft.round)
      .where('board_id', '=', board)
      .where('shown_at', 'is', null)
      .forShare()
      .executeTakeFirst();
    if (round === undefined) return refused(draft, 'round_over');
    if (!(await this.mayWrite(board, session.person.id, transaction))) {
      return refused(draft, 'forbidden');
    }

    const owner = ownerIn(round, session);
    const before = await transaction
      .selectFrom('hidden_note')
      .selectAll()
      .where('round_id', '=', round.id)
      .where('id', '=', draft.id)
      .forUpdate()
      .executeTakeFirst();
    if (before === undefined) {
      const former = await formerIds(transaction, board, [draft.id]);
      if (isOnBoard || former.has(draft.id)) return refused(draft, 'invalid');
    } else {
      if (!before.owner.equals(owner)) return refused(draft, 'forbidden');
      if (before.version >= draft.version) return refused(draft, 'outdated');
    }
    if (
      isAdded(draft, before) &&
      !(await hasRoom(transaction, { round, owner }, draft, openObjects))
    ) {
      return refused(draft, 'limit_reached');
    }
    return { round, owner };
  }
}

async function store(
  { round, owner }: Checked,
  { id, version, place: wanted, look, content }: HiddenNoteDraft,
  place: Point,
  transaction: Database,
): Promise<HiddenResult> {
  const isMoved = !isSameValue(place, wanted);
  const result = { id, version, status: 'saved', place: isMoved ? place : null } as const;
  const values = {
    version,
    place: JSON.stringify(place),
    look: JSON.stringify(round.look ?? look),
    content: content === null ? null : JSON.stringify(content),
  };
  const written = await transaction
    .insertInto('hidden_note')
    .values({ round_id: round.id, id, owner, ...values })
    .onConflict((conflict) =>
      conflict
        .columns(['round_id', 'id'])
        .doUpdateSet(values)
        .where('hidden_note.owner', '=', owner)
        .where('hidden_note.version', '<', version),
    )
    .returning('id')
    .executeTakeFirst();
  // Another tab has created the same note a moment ago.
  return written === undefined ? { ...result, status: 'outdated', place: null } : result;
}

/** Whether there is one more note than before. A deleted one leaves its row behind. */
function isAdded(
  { content }: HiddenNoteDraft,
  before: { readonly content: unknown } | undefined,
): boolean {
  return before === undefined || (before.content === null && content !== null);
}

/**
 * Whether the person may have one more note, and the board can hold it after the reveal. New notes of a
 * round are counted one after the other, or several could take the last place.
 */
async function hasRoom(
  transaction: Database,
  { round, owner }: Checked,
  { id }: HiddenNoteDraft,
  openObjects: number,
): Promise<boolean> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${round.id}::text, 0))`.execute(
    transaction,
  );
  const { own, shown } = await transaction
    .selectFrom('hidden_note')
    .select((note) => [
      note.fn.countAll<number>().filterWhere('owner', '=', owner).as('own'),
      note.fn.countAll<number>().filterWhere('content', 'is not', null).as('shown'),
    ])
    .where('round_id', '=', round.id)
    // Without the note itself, which another connection of the person may have saved a moment ago.
    .where('id', '!=', id)
    .executeTakeFirstOrThrow();
  return (
    own < limits.hiddenNotesPerPerson &&
    openObjects + shown < (await objectLimitOf(transaction, round.board_id))
  );
}

function countOpen({ objects }: BoardState): number {
  return [...objects.values()].filter(({ kind }) => kind !== 'hidden_sheet').length;
}

export function refused(
  { id, version }: HiddenNoteDraft,
  status: Exclude<HiddenResult['status'], 'saved'>,
): HiddenResult {
  return { id, version, status, place: null };
}

function placeWithin(
  rect: StoredRound['rect'],
  { place, look }: Pick<HiddenNoteDraft, 'place' | 'look'>,
): Point {
  if (rect === null) return place;
  const { x, y } = place;
  const { width, height } = noteSize(look);
  return {
    x: Math.max(rect.x, Math.min(rect.x + rect.width - width, x)),
    y: Math.max(rect.y, Math.min(rect.y + rect.height - height, y)),
  };
}
