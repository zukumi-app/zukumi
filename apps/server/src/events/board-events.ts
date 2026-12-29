import { Injectable } from '@nestjs/common';
import { can, idSchema, isGuest, limits, type BoardAction, type Id } from '@zukumi/model';
import {
  boardHappeningSchema,
  type BoardEvent,
  type BoardHappening,
  type Page,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import { isBehind } from '../database/behind.ts';
import type { Database } from '../database/database.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { hiddenIds } from '../withheld/withheld-store.ts';
import type { StoredHappening } from './tables.ts';
import { Inject } from '../inject.ts';

const positionSchema = z.object({
  at: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

/** What somebody has to be allowed to do to learn of an event. Who has access is as private as its list. */
const neededActions: Readonly<Record<BoardHappening['kind'], BoardAction>> = {
  renamed: 'view',
  access_changed: 'manage_access',
  team_access_changed: 'manage_access',
  moved_to_team: 'manage_access',
  taken_out_of_team: 'manage_access',
  project_changed: 'manage_access',
  link_created: 'manage_access',
  link_revoked: 'manage_access',
  version_kept: 'view',
  version_restored: 'view',
  round_started: 'view',
  vote_started: 'view',
  trashed: 'view',
  taken_from_trash: 'view',
};

/** What has happened to a board as a whole, apart from its contents. */
@Injectable()
export class BoardEvents {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
  }

  /**
   * Newest first. Guests do not get the list. What the reader may not know is left out by the query, so
   * that neither the pages nor their number tell that something is missing.
   */
  async list(
    board: Id,
    { person, role }: Session,
    cursor: string | undefined,
  ): Promise<Page<BoardEvent>> {
    const right = await this.access.require(board, person.id, 'view');
    if (isGuest(role)) throw new ProblemException('forbidden');
    const withheld = Object.entries(neededActions).flatMap(([kind, action]) =>
      can(right, action) ? [] : [kind],
    );
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.database
      .selectFrom('board_event')
      .select(['id', 'happened_at as at', 'person_id as by', 'subject_id as subject', 'happening'])
      .where('board_id', '=', board)
      .$if(withheld.length > 0, (query) =>
        query.where(sql<string>`happening ->> 'kind'`, 'not in', withheld),
      )
      .where(isBehind(after, 'happened_at', 'id'))
      .orderBy('happened_at', 'desc')
      .orderBy('id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    const ids = new Set(
      rows.flatMap(({ by, subject }) => [by, ...(subject === null ? [] : [subject])]),
    );
    const people = await knownPeople(this.database, [...ids], this.clock.now());
    const toldVotes = await this.toldVotes(board, rows);
    const names = can(right, 'see_history')
      ? await this.versionNames(board, rows)
      : new Map<Id, string | null>();
    return toPage(
      rows,
      limits.itemsPerPage,
      ({ id, at, by, subject, happening }) => ({
        id,
        at: at.toISOString(),
        by: people.get(by)?.ref ?? null,
        person: people.get(subject ?? '')?.ref ?? null,
        happening: boardHappeningSchema.parse(
          shownHappening(happening, { names, tellsQuestion: toldVotes.has(at.getTime()) }),
        ),
      }),
      ({ at, id }) => ({ at, id }),
    );
  }

  /** When the votes began whose question everybody may know, because it is not about a hidden frame. */
  private async toldVotes(
    board: Id,
    events: readonly { readonly at: Date; readonly happening: StoredHappening }[],
  ): Promise<ReadonlySet<number>> {
    const starts = events.flatMap(({ at, happening }) =>
      happening.kind === 'vote_started' ? [at] : [],
    );
    if (starts.length === 0) return new Set();
    const votes = await this.database
      .selectFrom('vote')
      .select(['started_at as at', 'frame_id as frame'])
      .where('board_id', '=', board)
      .where('started_at', 'in', starts)
      .execute();
    const hidden = await hiddenIds(this.database, board);
    const told = votes.filter(({ frame }) => frame === null || !hidden.has(frame));
    return new Set(told.map(({ at }) => at.getTime()));
  }

  /** As the versions are called now. */
  private async versionNames(
    board: Id,
    events: readonly { readonly happening: StoredHappening }[],
  ): Promise<ReadonlyMap<Id, string | null>> {
    const ids = events.flatMap(({ happening }) =>
      happening.kind === 'version_kept' ? [happening.version] : [],
    );
    if (ids.length === 0) return new Map();
    const versions = await this.database
      .selectFrom('board_version')
      .select(['id', 'name'])
      .where('board_id', '=', board)
      .where('id', 'in', ids)
      .execute();
    return new Map(versions.map(({ id, name }) => [id, name]));
  }
}

function shownHappening(
  happening: StoredHappening,
  { names, tellsQuestion }: { names: ReadonlyMap<Id, string | null>; tellsQuestion: boolean },
): BoardHappening {
  if (happening.kind === 'version_kept') {
    return { kind: happening.kind, name: names.get(happening.version) ?? null };
  }
  if (happening.kind === 'vote_started' && !tellsQuestion) return { ...happening, question: '' };
  return happening;
}
