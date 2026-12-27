import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { BoardState, Entry, Id, Seq } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { EntryObserver } from '../document/entry-observer.ts';
import { newAssignments } from './new-assignments.ts';
import { Notifications } from './notifications.ts';

/** Tells people that somebody has made them responsible for something, but not who it was. */
@Injectable()
export class AssignmentNotices implements EntryObserver, OnModuleInit {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Notifications) private readonly notifications: Notifications,
  ) {}

  onModuleInit(): void {
    this.documents.observeWith(this);
  }

  async saved(
    board: Id,
    entries: readonly Entry[],
    before: BoardState,
    transaction: Database,
    actors: ReadonlyMap<Seq, Id>,
  ): Promise<null> {
    const assignments = newAssignments(entries, before, actors);
    if (assignments.length === 0) return null;
    // Giving something to and fro must not fill the list.
    const unread = await transaction
      .selectFrom('notification')
      .select(['person_id as person', 'object_id as object'])
      .where('board_id', '=', board)
      .where('kind', '=', 'assigned')
      .where('read_at', 'is', null)
      .where(
        'person_id',
        'in',
        assignments.map(({ person }) => person),
      )
      .execute();
    const isUnread = ({ person, object }: { person: Id; object: Id }): boolean =>
      unread.some((each) => each.person === person && each.object === object);
    await this.notifications.add(
      transaction,
      assignments
        .filter((assignment) => !isUnread(assignment))
        .map(({ person, object }) => ({ person, object, kind: 'assigned', board, actor: null })),
    );
    return null;
  }
}
