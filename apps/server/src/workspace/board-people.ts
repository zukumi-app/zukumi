import { Injectable } from '@nestjs/common';
import { can, isGuest, type Id } from '@zukumi/model';
import { compareNames, type PeopleOnBoard } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { candidatesFor } from '../access/candidates.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

/** Names and colours for the ids a board contains. The document itself never carries names. */
@Injectable()
export class BoardPeople {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
  }

  /** Guests only see the names the board shows anyway, not who else has access. */
  async on(board: Id, { person, role }: Pick<Session, 'person' | 'role'>): Promise<PeopleOnBoard> {
    const right = await this.access.require(board, person.id, 'view');
    const { owner } = await this.database
      .selectFrom('board')
      .select('owner_id as owner')
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    const shown = new Set([...(owner === null ? [] : [owner]), ...(await this.authorsOn(board))]);
    const candidates = isGuest(role) ? [] : await candidatesFor(this.database, board);
    const rights = await this.access.rightsOf(board, [...new Set([...shown, ...candidates])]);
    const hasAccess = (id: Id): boolean => (rights.get(id)?.right ?? 'none') !== 'none';
    // Whoever has written stays named, also without access.
    const named = [...rights.keys()].filter((id) => shown.has(id) || hasAccess(id));
    const known = await knownPeople(this.database, named, this.clock.now());
    const people = [...known.values()]
      .map(({ ref }) => ref)
      .toSorted((a, b) => {
        const byName = compareNames(a.name ?? '', b.name ?? '');
        return byName === 0 ? compareNames(a.id, b.id) : byName;
      });
    // Only for those who can give a card away. It tells who has no access any more.
    const assignable = can(right, 'edit_objects')
      ? people.map(({ id }) => id).filter(hasAccess)
      : [];
    return { people, assignable };
  }

  /** Also whoever is in charge of something or stands there as a figure. */
  private async authorsOn(board: Id): Promise<Id[]> {
    const { objects } = await this.documents.open(board);
    const people = objects.flatMap(({ props }) => [
      'author' in props ? props.author : null,
      'assignee' in props ? props.assignee : null,
      'person' in props ? props.person : null,
    ]);
    return people.filter((person) => person !== null);
  }
}
