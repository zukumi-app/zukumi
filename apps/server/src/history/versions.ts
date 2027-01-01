import { Injectable } from '@nestjs/common';
import {
  can,
  changesProtected,
  idSchema,
  limits,
  restoreOperations,
  withoutHidden,
  type BoardState,
  type Id,
  type Seq,
} from '@zukumi/model';
import type { BoardVersion, Page, RestoredVersion, VersionContents } from '@zukumi/model/service';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { forgetRemovedTexts } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { recordEvent } from '../events/record-event.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople, type KnownPerson } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { WithheldParts } from '../withheld/withheld-parts.ts';
import { hiddenFor } from '../withheld/withheld-store.ts';
import { preparedTexts } from './new-texts.ts';
import {
  countNamedVersions,
  deleteSurplus,
  insertVersion,
  recentSafeguard,
  versionsOf,
  versionWithObjects,
  type StoredVersion,
} from './version-store.ts';
import { needsOf } from '../needs.ts';

const positionSchema = z.object({
  at: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

interface VersionsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly auditLog: AuditLog;
  readonly withheldParts: WithheldParts;
}
export const versionsNeeds = needsOf<VersionsNeeds>('Versions', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  auditLog: AuditLog,
  withheldParts: WithheldParts,
});

/** What a board was at certain moments. Nobody ever gets to see hidden contents in them. */
@Injectable()
export class Versions {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly auditLog: AuditLog;
  private readonly withheldParts: WithheldParts;

  constructor(
    @versionsNeeds.injected
    { database, clock, access, documents, auditLog, withheldParts }: VersionsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.auditLog = auditLog;
    this.withheldParts = withheldParts;
  }

  /** Newest first. */
  list(board: Id, person: Id, cursor: string | undefined): Promise<Page<BoardVersion>> {
    return this.access.answer(board, person, 'see_history', async () => {
      const after = decodeCursor(positionSchema, cursor);
      const rows = await versionsOf(this.database, board, after);
      const people = await this.peopleBehind(rows);
      return toPage(
        rows,
        limits.itemsPerPage,
        (row) => describe(row, people),
        ({ created_at: at, id }) => ({ at, id }),
      );
    });
  }

  /** Keeps the board as it is now under a name. */
  async create(board: Id, person: Id, name: string): Promise<BoardVersion> {
    return this.save(board, person, async (state, transaction, now) => {
      await refuseTooMany(transaction, board);
      const details = { kind: 'named', name, by: person, now } as const;
      const version = await insertVersion(transaction, board, state, details);
      const kept = { kind: 'version_kept', version: version.id } as const;
      await recordEvent(transaction, board, kept, { by: person, at: now });
      return version;
    });
  }

  /**
   * Keeps the board for some time, for example before all texts are replaced. The oldest safeguards
   * make room. While nothing changes, one is enough.
   */
  async safeguard(board: Id, person: Id): Promise<BoardVersion> {
    return this.save(board, person, async (state, transaction, now) => {
      const known = await recentSafeguard(transaction, board, state.seq, now);
      if (known !== null) return known;
      const details = { kind: 'automatic', name: null, by: person, now } as const;
      const version = await insertVersion(transaction, board, state, details);
      await deleteSurplus(transaction, board);
      return version;
    });
  }

  private async save(
    board: Id,
    person: Id,
    write: (state: BoardState, transaction: Database, now: Date) => Promise<StoredVersion>,
  ): Promise<BoardVersion> {
    const version = await this.documents.change(board, async (state, transaction) => {
      await this.access.requireLasting(board, person, 'see_history', transaction);
      const now = this.clock.now();
      await refuseDuringRound(transaction, board, now);
      return { operations: [], result: await write(state, transaction, now) };
    });
    return describe(version, await this.peopleBehind([version]));
  }

  show(board: Id, person: Id, id: Id): Promise<VersionContents> {
    return this.access.answer(board, person, 'see_history', async () => {
      const found = await versionWithObjects(this.database, board, id);
      if (found === null) throw new ProblemException('not_found');
      const hidden = await hiddenFor(this.database, board, found.objects);
      await this.documents.untilShown(board);
      return {
        version: describe(found.version, await this.peopleBehind([found.version])),
        objects: withoutHidden(found.objects, hidden),
      };
    });
  }

  /** A version with a name stays until somebody deletes it, however it came about. */
  async rename(board: Id, person: Id, id: Id, name: string): Promise<BoardVersion> {
    const version = await this.access.change(board, person, 'see_history', async (transaction) => {
      await this.access.requireLasting(board, person, 'see_history', transaction);
      const known = await transaction
        .selectFrom('board_version')
        .select('kind')
        .where('board_id', '=', board)
        .where('id', '=', id)
        .executeTakeFirst();
      if (known === undefined) throw new ProblemException('not_found');
      if (known.kind !== 'named') {
        await refuseTooMany(transaction, board);
        const origin = { by: person, at: this.clock.now() };
        await recordEvent(transaction, board, { kind: 'version_kept', version: id }, origin);
      }
      return transaction
        .updateTable('board_version')
        .set({ kind: 'named', name })
        .where('id', '=', id)
        .returning(['id', 'kind', 'name', 'created_at', 'created_by'])
        .executeTakeFirstOrThrow();
    });
    return describe(version, await this.peopleBehind([version]));
  }

  async delete(board: Id, person: Id, id: Id): Promise<void> {
    await this.access.change(board, person, 'erase_history', async (transaction) => {
      const { numDeletedRows } = await transaction
        .deleteFrom('board_version')
        .where('board_id', '=', board)
        .where('id', '=', id)
        .executeTakeFirst();
      if (numDeletedRows === 0n) throw new ProblemException('not_found');
      await this.auditLog.record(transaction, {
        actor: person,
        action: 'board.version_deleted',
        target: { type: 'board', id: board },
        before: { type: 'version', id },
      });
    });
  }

  /**
   * Brings the version back as a new change, which everybody gets at once. What the board was before
   * becomes a version of its own. Whoever saves something while it is being prepared is not overruled.
   */
  async restore(
    board: Id,
    session: Session,
    id: Id,
    ifUnchangedSince?: Seq,
  ): Promise<RestoredVersion> {
    const person = session.person.id;
    // Restoring keeps a version as well, which would name the administration for good.
    await this.access.requireLasting(board, person, 'see_history');
    const wanted = await versionWithObjects(this.database, board, id);
    if (wanted === null) throw new ProblemException('not_found');
    const current = await this.documents.read(board, (state) => state);
    const newText = await preparedTexts(current, wanted.objects);

    return this.documents.change<RestoredVersion>(board, async (state, transaction) => {
      const right = await this.access.require(board, person, 'see_history', transaction);
      const now = this.clock.now();
      await refuseDuringRound(transaction, board, now);
      if (state.seq !== (ifUnchangedSince ?? current.seq)) {
        throw new ProblemException('version_mismatch');
      }
      // Objects may have been deleted for good in the meantime.
      const latest = await versionWithObjects(transaction, board, id);
      if (latest === null) throw new ProblemException('not_found');
      const hidden = await hiddenFor(transaction, board, latest.objects);
      const operations = restoreOperations(state, latest.objects, { hidden, newText });
      const { withheldParts } = this;
      const isKnown = await withheldParts.knowsHiddenPicture(
        board,
        session,
        latest.objects,
        transaction,
      );
      const lacking = isKnown ? { lacksPictures: true as const } : {};
      if (operations.length === 0) {
        return { operations, result: { before: null, seq: state.seq, ...lacking } };
      }
      if (!can(right, 'protect') && changesProtected(state, operations)) {
        throw new ProblemException('forbidden');
      }
      const details = { kind: 'before_restore', name: null, by: person, now } as const;
      const before = await insertVersion(transaction, board, state, details);
      await deleteSurplus(transaction, board);
      const replaced = operations.flatMap((each) => (each.op === 'put' ? [each.object.id] : []));
      await forgetRemovedTexts(transaction, board, replaced);
      const madeAt = latest.version.created_at.toISOString();
      const origin = { by: person, at: now };
      await recordEvent(transaction, board, { kind: 'version_restored', madeAt }, origin);
      return { operations, result: { before: before.id, seq: state.seq + 1, ...lacking } };
    });
  }

  private async peopleBehind(versions: readonly StoredVersion[]): Promise<Map<Id, KnownPerson>> {
    const ids = new Set(versions.flatMap(({ created_by: by }) => by ?? []));
    return knownPeople(this.database, [...ids], this.clock.now());
  }
}

function describe(
  { id, kind, name, created_at: at, created_by: by }: StoredVersion,
  people: ReadonlyMap<Id, KnownPerson>,
): BoardVersion {
  return { id, at: at.toISOString(), kind, name, by: people.get(by ?? '')?.ref ?? null };
}

async function refuseTooMany(transaction: Database, board: Id): Promise<void> {
  if ((await countNamedVersions(transaction, board)) >= limits.namedVersions) {
    throw new ProblemException('too_many_versions');
  }
}
