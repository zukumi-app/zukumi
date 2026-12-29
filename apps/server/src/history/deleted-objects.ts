import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  completeObject,
  layerOrder,
  limits,
  seqSchema,
  standaloneCopies,
  targetsFirst,
  withoutHidden,
  type BoardObject,
  type Id,
  type Seq,
} from '@zukumi/model';
import type { DeletedErase, DeletedPage, DeletedStep } from '@zukumi/model/service';
import { sql } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { isBeingErased } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { deletedAmongHidden, emptyAmong, hiddenIds } from '../withheld/withheld-store.ts';
import { needsOf } from '../needs.ts';

/** A single one can contain thousands of objects. */
const stepsPerPage = 20;

interface StoredStep {
  readonly seq: Seq;
  readonly at: Date;
  readonly objects: readonly BoardObject[];
}

interface DeletedObjectsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly auditLog: AuditLog;
  readonly documents: Documents;
}
export const deletedObjectsNeeds = needsOf<DeletedObjectsNeeds>('DeletedObjects', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  auditLog: AuditLog,
  documents: Documents,
});

/** Objects somebody has deleted, as long as they are kept. */
@Injectable()
export class DeletedObjects {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly auditLog: AuditLog;
  private readonly documents: Documents;

  constructor(
    @deletedObjectsNeeds.injected
    { database, clock, access, auditLog, documents }: DeletedObjectsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.auditLog = auditLog;
    this.documents = documents;
  }

  /** Last deleted first. */
  async list(board: Id, person: Id, cursor: string | undefined): Promise<DeletedPage> {
    await this.access.require(board, person, 'see_history');
    const after = decodeCursor(seqSchema, cursor);
    const numbers = await this.numbersOf(board, after);
    const steps = new Map(
      (await stepsOf(this.database, board, numbers.slice(0, stepsPerPage))).map((step) => [
        step.seq,
        step,
      ]),
    );
    await this.documents.untilShown(board);
    const { items, next } = toPage(
      numbers,
      stepsPerPage,
      (seq) => steps.get(seq),
      (seq) => seq,
    );
    return {
      items: items.flatMap((step) => (step === undefined ? [] : [describe(step)])),
      next,
      keptDays: await this.keptDays(board),
    };
  }

  /** Each organization can shorten it. */
  private async keptDays(board: Id): Promise<number> {
    const { days } = await this.database
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .select('organization.deleted_object_days as days')
      .where('board.id', '=', board)
      .executeTakeFirstOrThrow();
    return days;
  }

  /**
   * Orders to delete everything of the steps for good, also from versions and entries. Refuses if one
   * of them no longer has exactly the objects that were confirmed.
   */
  async erase(board: Id, person: Id, { steps, fingerprints = [] }: DeletedErase): Promise<void> {
    await this.access.change(board, person, 'erase_history', async (transaction) => {
      const found = await stepsOf(transaction, board, steps);
      const now = new Map(found.map((step) => [step.seq, fingerprintOf(step)]));
      const isAsSeen = (seq: Seq, index: number) =>
        now.has(seq) && now.get(seq) === fingerprints[index];
      if (!steps.every(isAsSeen)) throw new ProblemException('version_mismatch');
      const objects = found.flatMap((step) => step.objects.map(({ id }) => id));
      await transaction
        .insertInto('deletion_order')
        .values({
          id: randomUUID(),
          kind: 'objects',
          target: board,
          board_id: board,
          objects: sql<Id[]>`${objects}::uuid[]`,
          ordered_by: person,
          ordered_at: this.clock.now(),
        })
        .execute();
      await this.auditLog.record(transaction, {
        actor: person,
        action: 'board.objects_erased',
        target: { type: 'board', id: board },
        after: objects.length,
      });
    });
    await this.documents.renewSnapshot(board);
  }

  /** Numbers of the entries that have deleted something, one more than fits on a page. */
  private async numbersOf(board: Id, after: Seq | null): Promise<Seq[]> {
    const rows = await this.database
      .selectFrom('deleted_object')
      .select('seq')
      .distinct()
      .where('board_id', '=', board)
      .where((builder) => builder.not(isBeingErased(builder)))
      .$if(after !== null, (query) => query.where('seq', '<', after ?? 0))
      .orderBy('seq', 'desc')
      .limit(stepsPerPage + 1)
      .execute();
    return rows.map(({ seq }) => seq);
  }
}

/** Without what is hidden right now. A step with nothing else is missing. */
async function stepsOf(
  database: Database,
  board: Id,
  numbers: readonly Seq[],
): Promise<StoredStep[]> {
  if (numbers.length === 0) return [];
  const rows = await database
    .selectFrom('deleted_object')
    .select(['seq', 'object', 'deleted_at as at'])
    .where('board_id', '=', board)
    .where('seq', 'in', numbers)
    .where((builder) => builder.not(isBeingErased(builder)))
    .execute();
  // What it was tied to may have been deleted in another step.
  const ids = rows.map(({ object }) => object.id);
  const hidden = new Set([
    ...(await hiddenIds(database, board)),
    ...(await deletedAmongHidden(database, board, ids)),
    ...(await emptyAmong(
      database,
      board,
      rows.map(({ object }) => object),
    )),
  ]);
  return [...Map.groupBy(rows, ({ seq }) => seq)].flatMap(([seq, deleted]) => {
    const [first] = deleted;
    const objects = withoutHidden(
      // Hidden notes leave their sheets behind when they are revealed.
      deleted.flatMap(({ object }) =>
        object.kind === 'hidden_sheet' ? [] : [completeObject(object)],
      ),
      hidden,
    );
    return first === undefined || objects.length === 0 ? [] : [{ seq, at: first.at, objects }];
  });
}

/** The same for the same objects, in whatever order the database returns them. */
function fingerprintOf({ objects }: StoredStep): string {
  const ids = objects.map(({ id }) => id).toSorted();
  return createHash('sha256').update(ids.join()).digest('hex');
}

function describe(step: StoredStep): DeletedStep {
  const { seq, at, objects } = step;
  const known = new Map(objects.map((object) => [object.id, object]));
  const shown = layerOrder(objects).slice(-limits.previewObjects);
  return {
    seq,
    at: at.toISOString(),
    // Many come back in parts, and then nothing may come before what it refers to.
    ids: targetsFirst(objects, (object) => object).map(({ id }) => id),
    fingerprint: fingerprintOf(step),
    objects: standaloneCopies(shown, (id) => known.get(id)),
  };
}
