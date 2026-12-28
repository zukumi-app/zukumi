import { Injectable } from '@nestjs/common';
import { can, isGuest, mayControl, mayModerate, type Id, type Right } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import {
  changeWorkshop,
  countWorkshopChange,
  facilitatorsOf,
  openWorkshop,
  settingsOf,
  workshopOf,
  type StoredWorkshop,
} from './workshop-store.ts';
import { Inject } from '../inject.ts';

/** Without a sign of life for this long, others may take over. */
const awayAfterMs = 2 * 60 * 1000;

/** What a change of the workshop works with, under the lock of the board. */
export interface Moderated {
  readonly transaction: Database;
  readonly now: Date;
  readonly right: Right;
  /** Both as they were before the change. */
  readonly version: number;
  readonly workshop: StoredWorkshop;
}

type Write<T> = (moderated: Moderated) => Promise<T>;

/** Decides who may steer a workshop. Every change by whoever moderates goes through here. */
@Injectable()
export class Moderation {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly bus: Bus;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Bus) bus: Bus,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.bus = bus;
  }

  /** For whoever has control right now. With nobody moderating, the person becomes the moderator. */
  async control<T>(board: Id, session: Session, write: Write<T>): Promise<T> {
    const person = session.person.id;
    return this.prepare(board, session, async (moderated) => {
      const { transaction, now, right, workshop } = moderated;
      const moderator = await this.moderatorOf(board, workshop, transaction);
      if (!mayControl({ person, right, mayModerate: true, moderator })) {
        throw new ProblemException('forbidden');
      }
      if (moderator === null || moderator.isAway || moderator.id === person) {
        await changeWorkshop(transaction, board, { moderator_id: person, moderator_seen_at: now });
      }
      return write(moderated);
    });
  }

  /** For everybody who may moderate, also while somebody else does. */
  async prepare<T>(board: Id, { person, role }: Session, write: Write<T>): Promise<T> {
    const saved = await this.access.change(
      board,
      person.id,
      'edit_objects',
      async (transaction) => {
        const now = this.clock.now();
        const right = await this.access.require(board, person.id, 'edit_objects', transaction);
        const candidate = { id: person.id, right, isGuest: isGuest(role) };
        if (!(await this.isAllowed(board, candidate, transaction))) {
          throw new ProblemException('forbidden');
        }
        const { version } = await settingsOf(transaction, board);
        const workshop = await openWorkshop(transaction, board);
        const result = await write({ transaction, now, right, version, workshop });
        return { result, version: await countWorkshopChange(transaction, board) };
      },
    );
    this.announce(board, saved.version);
    return saved.result;
  }

  /** Tells every instance about a new version of the workshop. */
  announce(board: Id, version: number): void {
    this.bus.tellBoard(board, { type: 'workshop', version });
  }

  /** Whether the person has control at this moment, for what is never stored. */
  async hasControl(board: Id, person: Id): Promise<boolean> {
    const right = await this.access.rightFor(board, person);
    if (!can(right, 'edit_objects') || !(await this.mayStillModerate(board, person))) return false;
    const moderator = await this.moderatorOf(board, await workshopOf(this.database, board));
    return mayControl({ person, right, mayModerate: true, moderator });
  }

  /** Has to be called regularly while the moderator is on the board. */
  async keepPresent(board: Id, person: Id): Promise<void> {
    const now = this.clock.now();
    const workshop = await workshopOf(this.database, board);
    if (workshop.moderator_id !== person || !(await this.mayStillModerate(board, person))) return;
    if (!hasLeft(workshop, now)) {
      await renewModerator(this.database, board, person, now);
      return;
    }
    const version = await this.database.transaction().execute(async (transaction) => {
      // Counts first, because its lock comes before the one of the workshop everywhere.
      const counted = await countWorkshopChange(transaction, board);
      await renewModerator(transaction, board, person, now);
      return counted;
    });
    this.announce(board, version);
  }

  /** Whoever may no longer moderate counts as away, so that others can take over at once. */
  async moderatorOf(
    board: Id,
    workshop: StoredWorkshop,
    database: Database = this.database,
  ): Promise<{ id: Id; isAway: boolean } | null> {
    const { moderator_id: id } = workshop;
    if (id === null) return null;
    const isAway =
      hasLeft(workshop, this.clock.now()) || !(await this.mayStillModerate(board, id, database));
    return { id, isAway };
  }

  /** Whether the person may moderate at all, whoever does so right now. */
  async mayModerate(board: Id, { person }: Session, database?: Database): Promise<boolean> {
    return this.mayStillModerate(board, person.id, database);
  }

  /** Without the right to view, the board does not exist for the person. */
  async requireModerating(
    board: Id,
    session: Session,
    database: Database = this.database,
  ): Promise<void> {
    await this.access.require(board, session.person.id, 'edit_objects', database);
    if (!(await this.mayModerate(board, session, database))) {
      throw new ProblemException('forbidden');
    }
  }

  /** Reads the role as well, for open connections and for somebody who is not asking right now. */
  async mayStillModerate(
    board: Id,
    person: Id,
    database: Database = this.database,
  ): Promise<boolean> {
    return (await this.moderatorsAmong(board, [person], database)).has(person);
  }

  /** Those of the people who may moderate. Asks the same few questions for any number of them. */
  async moderatorsAmong(
    board: Id,
    people: readonly Id[],
    database: Database = this.database,
  ): Promise<ReadonlySet<Id>> {
    const known = await knownPeople(database, people, this.clock.now());
    const rights = await this.access.rightsOf(board, people, database);
    const { mode } = await settingsOf(database, board);
    const named = new Set(await facilitatorsOf(database, board));
    const allowed = [...known].filter(([id, { role }]) => {
      const { right = 'none', isVisit = false } = rights.get(id) ?? {};
      return mayModerate({ right, isGuest: isGuest(role), isNamed: named.has(id), mode, isVisit });
    });
    return new Set(allowed.map(([id]) => id));
  }

  async isAllowed(
    board: Id,
    {
      id,
      right,
      isGuest: visits,
    }: { readonly id: Id; readonly right: Right; readonly isGuest: boolean },
    database: Database = this.database,
  ): Promise<boolean> {
    const { mode } = await settingsOf(database, board);
    const named = await facilitatorsOf(database, board);
    const rights = await this.access.rightsOf(board, [id], database);
    const isVisit = rights.get(id)?.isVisit ?? false;
    return mayModerate({ right, isGuest: visits, isNamed: named.includes(id), mode, isVisit });
  }
}

function hasLeft({ moderator_seen_at: seenAt }: StoredWorkshop, now: Date): boolean {
  return seenAt === null || now.getTime() >= awayFrom(seenAt);
}

/** From when on the moderator counts as away without another sign of life. */
export function awayFrom(seenAt: Date): number {
  return seenAt.getTime() + awayAfterMs;
}

/** Somebody else may have taken over in the meantime. */
async function renewModerator(database: Database, board: Id, person: Id, now: Date): Promise<void> {
  await database
    .updateTable('workshop')
    .set({ moderator_seen_at: now })
    .where('board_id', '=', board)
    .where('moderator_id', '=', person)
    .execute();
}
