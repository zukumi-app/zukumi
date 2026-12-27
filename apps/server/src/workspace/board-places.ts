import { Inject, Injectable } from '@nestjs/common';
import {
  compareNames,
  limits,
  type AuditReference,
  type Id,
  type PersonRef,
  type PlaceChange,
  type PlacePreview,
  type Right,
} from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { candidatesFor } from '../access/candidates.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import type { StoredHappening } from '../events/tables.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { giveFullAccess, holdTeamOf, placeColumnsFor } from './place-columns.ts';

interface Moved {
  /** What every member of the team may do. */
  readonly before: Right | null;
  readonly after: Right | null;
  readonly teams: { readonly before: Id | null; readonly after: Id | null };
  readonly projects: { readonly before: Id | null; readonly after: Id | null };
  readonly places: { readonly before: AuditReference; readonly after: AuditReference };
  /** What an entry gives the person who moves the board. */
  readonly ownRight: { readonly before: Right | null; readonly after: Right | null };
}

/** Moves boards between people, teams and projects. */
@Injectable()
export class BoardPlaces {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async move(board: Id, { person }: Session, choice: PlaceChange): Promise<void> {
    const holdTeam = (transaction: Database) => holdTeamOf(transaction, choice);
    const write = async (transaction: DatabaseTransaction) => {
      const moved = await this.write(transaction, board, person.id, choice);
      const { places, ownRight } = moved;
      // Without a team there is nobody who has access by default.
      const [before, after] = [moved.before ?? 'none', moved.after ?? 'none'];
      const event = { actor: person.id, target: { type: 'board', id: board } } as const;
      if (places.before.id !== places.after.id) {
        await this.audit.record(transaction, {
          ...event,
          action: 'board.place_changed',
          ...places,
        });
      }
      if (before !== after) {
        await this.audit.record(transaction, {
          ...event,
          action: 'board.default_changed',
          before,
          after,
        });
      }
      if (ownRight.before !== ownRight.after) {
        await this.audit.record(transaction, {
          ...event,
          action: 'board.access_changed',
          before: { person: person.id, value: ownRight.before },
          after: { person: person.id, value: ownRight.after },
        });
      }
      const origin = { by: person.id, at: this.clock.now() };
      for (const happening of happeningsOf(moved)) {
        await recordEvent(transaction, board, happening, origin);
      }
    };
    await this.access.changeAccess(board, person.id, 'manage_access', write, 'in_use', holdTeam);
  }

  /** Moves the board, looks who may read it and takes everything back. So there is only one rule. */
  async preview(board: Id, { person }: Session, choice: PlaceChange): Promise<PlacePreview> {
    await this.access.require(board, person.id, 'manage_access');
    const transaction = await this.database.startTransaction().execute();
    try {
      await holdTeamOf(transaction, choice);
      const before = await this.readersOf(transaction, board);
      const { after: memberDefault } = await this.write(transaction, board, person.id, choice);
      const after = await this.readersOf(transaction, board);
      const gain = [...after].filter((id) => !before.has(id));
      const lose = [...before].filter((id) => !after.has(id));
      return {
        gain: await this.firstByName(transaction, gain),
        lose: await this.firstByName(transaction, lose),
        gainCount: gain.length,
        loseCount: lose.length,
        memberDefault,
      };
    } finally {
      await transaction.rollback().execute();
    }
  }

  /** Returns the place and what the members of the team may do, before and after. Needs full access to the board. */
  private async write(
    transaction: Database,
    board: Id,
    person: Id,
    choice: PlaceChange,
  ): Promise<Moved> {
    const before = await transaction
      .selectFrom('board')
      .select([
        'owner_id as owner',
        'team_id as team',
        'project_id as project',
        'member_default as memberDefault',
      ])
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    const rightBefore = await entryFor(transaction, board, person);
    const staysInTeam = choice.type === 'team' && choice.team === before.team;
    if (!staysInTeam) await this.requireSayOverPlace(transaction, board, person);
    const columns = await placeColumnsFor(transaction, person, withDefault(choice, before));
    await transaction
      .updateTable('board')
      .set((builder) => ({ ...columns, version: builder('version', '+', 1) }))
      .where('id', '=', board)
      .execute();
    // Whoever brings a board along keeps full access to it.
    if (!staysInTeam && columns.team_id !== null) await giveFullAccess(transaction, board, person);
    if (columns.owner_id !== null) {
      await transaction
        .deleteFrom('board_access')
        .where('board_id', '=', board)
        .where('account_id', '=', columns.owner_id)
        .execute();
    }
    return {
      before: before.memberDefault,
      after: columns.member_default,
      teams: { before: before.team, after: columns.team_id },
      projects: { before: before.project, after: columns.project_id },
      places: {
        before: placeOf(before.owner, before.team, before.project),
        after: placeOf(columns.owner_id, columns.team_id, columns.project_id),
      },
      ownRight: { before: rightBefore, after: await entryFor(transaction, board, person) },
    };
  }

  /**
   * Whoever takes a board out of its place takes it away from others. So full access to the board is not
   * enough: a personal board needs its owner, a board of a team an owner or administrator of the team.
   */
  private async requireSayOverPlace(transaction: Database, board: Id, person: Id): Promise<void> {
    const rights = await this.access.rightsOf(board, [person], transaction);
    const source = rights.get(person)?.source;
    if (source !== 'owner' && source !== 'team_role') throw new ProblemException('forbidden');
  }

  private async readersOf(database: Database, board: Id): Promise<Set<Id>> {
    const candidates = await candidatesFor(database, board);
    const rights = await this.access.rightsOf(board, candidates, database);
    return new Set([...rights].flatMap(([id, { right }]) => (right === 'none' ? [] : [id])));
  }

  private async firstByName(database: Database, ids: readonly Id[]): Promise<PersonRef[]> {
    const known = await knownPeople(database, ids, this.clock.now());
    return [...known.values()]
      .map(({ ref }) => ref)
      .toSorted((a, b) => compareNames(a.name ?? '', b.name ?? '') || compareNames(a.id, b.id))
      .slice(0, limits.itemsPerPage);
  }
}

async function entryFor(transaction: Database, board: Id, account: Id): Promise<Right | null> {
  const entry = await transaction
    .selectFrom('board_access')
    .select('access_right as right')
    .where('board_id', '=', board)
    .where('account_id', '=', account)
    .executeTakeFirst();
  return entry?.right ?? null;
}

/** The closest one is enough, because a project never changes its team. */
function placeOf(owner: Id | null, team: Id | null, project: Id | null): AuditReference {
  if (project !== null) return { type: 'project', id: project };
  if (team !== null) return { type: 'team', id: team };
  if (owner !== null) return { type: 'account', id: owner };
  throw new Error('A board has neither an owner nor a team');
}

/** Everything about the move that can change who has access. */
function happeningsOf({ before, after, teams, projects }: Moved): StoredHappening[] {
  if (teams.after === null || after === null) {
    return teams.before === null ? [] : [{ kind: 'taken_out_of_team' }];
  }
  if (teams.after !== teams.before) return [{ kind: 'moved_to_team', right: after }];
  return [
    ...(projects.after === projects.before ? [] : [{ kind: 'project_changed' } as const]),
    ...(after === before ? [] : [{ kind: 'team_access_changed', right: after } as const]),
  ];
}

/** A team never gets more than the last one had, unless somebody has chosen it. */
function withDefault(
  choice: PlaceChange,
  { memberDefault }: { readonly memberDefault: Right | null },
): PlaceChange {
  if (choice.type === 'personal' || memberDefault === null) return choice;
  return { memberDefault, ...choice };
}
