import { Injectable } from '@nestjs/common';
import { can, limits, type Id, type Right } from '@zukumi/model';
import {
  compareNames,
  type AuditReference,
  type PersonRef,
  type PlaceChange,
  type PlaceOfBoards,
  type PlacePreview,
  type PlacePreviews,
  type ProblemCode,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import type { StoredHappening } from '../events/tables.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople, type KnownPerson } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { accessChanges, type Readers } from './access-changes.ts';
import { guestsWithFullEntry } from './guest-entries.ts';
import { giveFullAccess, holdTeamOf, placeColumnsFor, type PlaceColumns } from './place-columns.ts';
import { Inject } from '../inject.ts';

interface Place {
  readonly owner: Id | null;
  readonly team: Id | null;
  readonly project: Id | null;
  readonly memberDefault: Right | null;
}

/** Moving a board carries it out, and a preview looks what it would change. */
interface Plan {
  readonly board: Id;
  readonly before: Place;
  readonly columns: PlaceColumns;
  /** The entry of the person who moves the board. */
  readonly ownRight: { readonly before: Right | null; readonly after: Right | null };
  /** Guests of the team it leaves, whose full access was never more than the right to edit. */
  readonly limited: readonly Id[];
}

interface Moved {
  /** What every member of the team may do. */
  readonly before: Right | null;
  readonly after: Right | null;
  readonly teams: { readonly before: Id | null; readonly after: Id | null };
  readonly projects: { readonly before: Id | null; readonly after: Id | null };
  readonly places: { readonly before: AuditReference; readonly after: AuditReference };
  /** What an entry gives the person who moves the board. */
  readonly ownRight: { readonly before: Right | null; readonly after: Right | null };
  readonly limited: readonly Id[];
}

const refusals: ReadonlySet<ProblemCode> = new Set(['forbidden', 'not_found']);

/** In a list of boards, the numbers say the rest. */
const namedPerBoard = 10;

const nobody: Readers = new Map();

/** Moves boards between people, teams and projects. */
@Injectable()
export class BoardPlaces {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly audit: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(AuditLog) audit: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.audit = audit;
  }

  async move(board: Id, { person }: Session, choice: PlaceChange): Promise<void> {
    const holdTeam = (transaction: Database) => holdTeamOf(transaction, choice);
    const write = async (transaction: DatabaseTransaction) => {
      const moved = await this.write(transaction, board, person.id, choice);
      const { places, ownRight, limited } = moved;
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
      for (const account of limited) {
        await this.audit.record(transaction, {
          ...event,
          action: 'board.access_changed',
          before: { person: account, value: 'full' },
          after: { person: account, value: 'edit' },
        });
      }
      const origin = { by: person.id, at: this.clock.now() };
      for (const happening of happeningsOf(moved)) {
        await recordEvent(transaction, board, happening, origin);
      }
    };
    const asked = { action: 'manage_access', lockFirst: holdTeam } as const;
    await this.access.changeAccess(board, person.id, asked, write);
  }

  async preview(board: Id, { person }: Session, choice: PlaceChange): Promise<PlacePreview> {
    await this.access.require(board, person.id, 'manage_access');
    const previews = await this.previewsOf([board], person.id, choice, limits.itemsPerPage);
    const preview = previews.get(board);
    if (preview === undefined) throw new ProblemException('forbidden');
    return preview;
  }

  async previewAll({ person }: Session, { boards, place }: PlaceOfBoards): Promise<PlacePreviews> {
    const wanted = [...new Set(boards)];
    const rights = await this.access.rightsOn(wanted, person.id);
    const manageable = wanted.filter((board) =>
      can(rights.get(board)?.right ?? 'none', 'manage_access'),
    );
    const previews = await this.previewsOf(manageable, person.id, place, namedPerBoard).catch(
      (error: unknown) => {
        // The person may not bring anything there.
        if (error instanceof ProblemException && refusals.has(error.code)) return null;
        throw error;
      },
    );
    return { previews: wanted.map((board) => ({ board, preview: previews?.get(board) ?? null })) };
  }

  /** Only reads, so nobody has to wait. Boards the person may not take away are missing. */
  private async previewsOf(
    boards: readonly Id[],
    person: Id,
    choice: PlaceChange,
    named: number,
  ): Promise<Map<Id, PlacePreview>> {
    if (boards.length === 0) return new Map();
    const plans = await this.plan(this.database, boards, person, choice);
    const ids = plans.map(({ board }) => board);
    const moves = plans.map(({ board, columns, ownRight, limited }) => ({
      ...columns,
      id: board,
      person,
      entry: ownRight.after,
      limited,
    }));
    const [before, after] = await Promise.all([
      this.access.readersOf(ids),
      this.access.readersOf(ids, moves),
    ]);
    const changes = plans.map(({ board, columns: { member_default: memberDefault } }) => {
      const found = accessChanges(before.get(board) ?? nobody, after.get(board) ?? nobody);
      return { board, memberDefault, ...found };
    });
    const affected = new Set(
      changes.flatMap(({ gain, lose, shifts }) => [
        ...gain,
        ...lose,
        ...shifts.flatMap(({ people }) => people),
      ]),
    );
    const known = await knownPeople(this.database, [...affected], this.clock.now());
    return new Map(
      changes.map(({ board, memberDefault, gain, lose, shifts }) => [
        board,
        {
          memberDefault,
          gain: firstByName(known, gain, named),
          lose: firstByName(known, lose, named),
          gainCount: gain.length,
          loseCount: lose.length,
          shifts: shifts.map(({ people, ...rights }) => ({
            ...rights,
            people: firstByName(known, people, named),
            count: people.length,
          })),
        },
      ]),
    );
  }

  /**
   * What the move of each board writes. Needs full access to the boards. Those the person may not take
   * away are missing.
   */
  private async plan(
    database: Database,
    boards: readonly Id[],
    person: Id,
    choice: PlaceChange,
  ): Promise<Plan[]> {
    const places = await database
      .selectFrom('board')
      .select([
        'id as board',
        'owner_id as owner',
        'team_id as team',
        'project_id as project',
        'member_default as memberDefault',
      ])
      .where('id', 'in', boards)
      .execute();
    const isLeaving = ({ team }: { readonly team: Id | null }): boolean =>
      choice.type === 'personal' || choice.team !== team;
    const leaving = places.filter(isLeaving).map(({ board }) => board);
    const removable = await this.removable(database, leaving, person);
    const moving = places.filter((place) => !isLeaving(place) || removable.has(place.board));
    if (moving.length === 0) return [];
    const target = await placeColumnsFor(database, person, choice);
    const entries = await entriesFor(database, boards, person);
    const guests = await guestsWithFullEntry(database, leaving);
    return moving.map(({ board, ...before }) => {
      const entry = entries.get(board) ?? null;
      // Whoever brings a board along keeps full access to it. An owner needs no entry.
      const entryAfter = isLeaving(before) ? 'full' : entry;
      return {
        board,
        before,
        columns: { ...target, member_default: defaultFor(choice, before, target) },
        ownRight: { before: entry, after: target.owner_id === null ? entryAfter : null },
        limited: guests.get(board) ?? [],
      };
    });
  }

  /** Returns the place and what the members of the team may do, before and after. */
  private async write(
    transaction: Database,
    board: Id,
    person: Id,
    choice: PlaceChange,
  ): Promise<Moved> {
    const [plan] = await this.plan(transaction, [board], person, choice);
    if (plan === undefined) throw new ProblemException('forbidden');
    const { before, columns, ownRight, limited } = plan;
    const hasNewOwners = before.owner !== columns.owner_id || before.team !== columns.team_id;
    await transaction
      .updateTable('board')
      .set((builder) => ({
        ...columns,
        // New owners have not been told yet that nobody uses the board.
        ...(hasNewOwners && { unused_notice_at: null }),
        version: builder('version', '+', 1),
      }))
      .where('id', '=', board)
      .execute();
    if (limited.length > 0) {
      await transaction
        .updateTable('board_access')
        .set({ access_right: 'edit' })
        .where('board_id', '=', board)
        .where('account_id', 'in', limited)
        .execute();
    }
    if (ownRight.after === 'full') await giveFullAccess(transaction, board, person);
    if (ownRight.after === null) {
      await transaction
        .deleteFrom('board_access')
        .where('board_id', '=', board)
        .where('account_id', '=', person)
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
      ownRight,
      limited,
    };
  }

  /**
   * Whoever takes a board out of its place takes it away from others. So full access to the board is not
   * enough: a personal board needs its owner, a board of a team an owner or administrator of the team.
   */
  private async removable(database: Database, boards: readonly Id[], person: Id): Promise<Set<Id>> {
    const rights = await this.access.rightsOn(boards, person, database);
    return new Set(
      boards.filter((board) => {
        const source = rights.get(board)?.source;
        return source === 'owner' || source === 'team_role';
      }),
    );
  }
}

function firstByName(
  known: ReadonlyMap<Id, KnownPerson>,
  ids: readonly Id[],
  count: number,
): PersonRef[] {
  return ids
    .flatMap((id) => known.get(id)?.ref ?? [])
    .toSorted((a, b) => {
      const byName = compareNames(a.name ?? '', b.name ?? '');
      return byName === 0 ? compareNames(a.id, b.id) : byName;
    })
    .slice(0, count);
}

async function entriesFor(
  database: Database,
  boards: readonly Id[],
  account: Id,
): Promise<Map<Id, Right>> {
  const entries = await database
    .selectFrom('board_access')
    .select(['board_id as board', 'access_right as right'])
    .where('board_id', 'in', boards)
    .where('account_id', '=', account)
    .execute();
  return new Map(entries.map(({ board, right }) => [board, right]));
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
function defaultFor(choice: PlaceChange, before: Place, target: PlaceColumns): Right | null {
  if (choice.type === 'personal') return null;
  return choice.memberDefault ?? before.memberDefault ?? target.member_default;
}
