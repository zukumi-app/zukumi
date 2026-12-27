import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { can, type Id } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { candidatesFor } from '../access/candidates.ts';
import { Bus } from '../bus/bus.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Database } from '../database/database.ts';
import { Deadlines, type DueTask } from '../deadlines/deadlines.ts';
import { Notifications } from '../notifications/notifications.ts';
import { DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';

/** Tells people who may moderate about reports once they may see them. */
@Injectable()
export class ReportNotices implements DueTask, OnModuleInit {
  readonly name = 'tell about reports';

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(Deadlines) private readonly deadlines: Deadlines,
    @Inject(Moderation) private readonly moderation: Moderation,
    @Inject(Notifications) private readonly notifications: Notifications,
    @Inject(PresentPeople) private readonly presentPeople: PresentPeople,
  ) {}

  onModuleInit(): void {
    this.deadlines.add(this);
  }

  /** Whoever has the board open is told there. If that gets lost, the list shows it next time. */
  async claim(now: Date): Promise<(() => Promise<void>) | null> {
    const due = await this.database
      .selectFrom('report')
      .select('board_id as board')
      .where('is_told', '=', false)
      .where('shown_at', '<=', now)
      .orderBy('shown_at')
      .limit(1)
      .executeTakeFirst();
    if (due === undefined) return null;
    const { board } = due;
    // Asks many questions, so it comes before others have to wait for the board.
    const absent = await this.absentModerators(board);
    const isFirst = await this.database.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('board')
        .select('id')
        .where('id', '=', board)
        .forNoKeyUpdate()
        .execute();
      const { numUpdatedRows } = await transaction
        .updateTable('report')
        .set({ is_told: true })
        .where('board_id', '=', board)
        .where('is_told', '=', false)
        .where('shown_at', '<=', now)
        .executeTakeFirstOrThrow();
      if (numUpdatedRows === 0n) return false;
      await this.notify(transaction, board, absent);
      return true;
    });
    if (!isFirst) return null;
    return () => {
      this.bus.tellBoard(board, { type: 'reports' });
      return Promise.resolve();
    };
  }

  /** At most one unread notification for each board. It names nobody and nothing. */
  private async notify(transaction: Database, board: Id, people: readonly Id[]): Promise<void> {
    if (people.length === 0) return;
    const unread = await transaction
      .selectFrom('notification')
      .select('person_id as person')
      .where('board_id', '=', board)
      .where('kind', '=', 'reported')
      .where('read_at', 'is', null)
      .where('person_id', 'in', people)
      .execute();
    const known = new Set(unread.map(({ person }) => person));
    const recipients = people.filter((person) => !known.has(person));
    await this.notifications.add(
      transaction,
      recipients.map((person) => ({ person, kind: 'reported', board, actor: null })),
    );
  }

  private async absentModerators(board: Id): Promise<Id[]> {
    const present = (await this.presentPeople.on([board])).get(board) ?? [];
    const here = new Set(present.map(({ id }) => id));
    const candidates = await candidatesFor(this.database, board);
    const away = candidates.filter((person) => !here.has(person));
    const rights = await this.access.rightsOf(board, away);
    const absent: Id[] = [];
    for (const person of away) {
      if (!can(rights.get(person)?.right ?? 'none', 'edit_objects')) continue;
      if (await this.moderation.mayStillModerate(board, person)) absent.push(person);
    }
    return absent;
  }
}
