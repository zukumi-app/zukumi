import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { BoardAction, Id } from '@zukumi/model';
import type {
  BoardReactions,
  ReactionEmoji,
  NoteReactions,
  ReactingPeople,
} from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import { refuseWhileIncognito } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { needsOf } from '../needs.ts';

interface ReactionsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly bus: Bus;
}
export const reactionsNeeds = needsOf<ReactionsNeeds>('Reactions', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  bus: Bus,
});

/** Reactions to notes. They are no part of the document, so copies of a note start without any. */
@Injectable()
export class Reactions {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly bus: Bus;

  constructor(
    @reactionsNeeds.injected { database, clock, access, documents, bus }: ReactionsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.bus = bus;
  }

  async list(board: Id, person: Id): Promise<BoardReactions> {
    await this.access.require(board, person, 'view');
    const rows = await this.database
      .selectFrom('note_reaction')
      .select(['object_id as object', 'person_id as person', 'emoji'])
      .where('board_id', '=', board)
      .where('cleared_in', 'is', null)
      .orderBy('object_id')
      .execute();
    const byNote = Map.groupBy(rows, ({ object }) => object);
    // Nobody may learn that a note which is gone or hidden had reactions.
    const existing = await this.documents.existing(board, [...byNote.keys()]);
    return {
      notes: [...byNote]
        .filter(([object]) => existing.has(object))
        .map(([object, reactions]) => summaryOf(object, reactions, person)),
    };
  }

  async peopleOf(board: Id, person: Id, object: Id): Promise<ReactingPeople> {
    await this.access.require(board, person, 'view');
    await refuseWhileIncognito(this.database, board, this.clock.now());
    await this.requireNote(board, object);
    const rows = await this.reactionsTo(board, object);
    const people = await knownPeople(
      this.database,
      rows.map((row) => row.person),
      this.clock.now(),
    );
    return {
      people: rows.flatMap(({ person: id, emoji }) => {
        const known = people.get(id);
        return known === undefined ? [] : [{ person: known.ref, emoji }];
      }),
    };
  }

  /** Replaces the reaction the person had before. */
  react(board: Id, person: Id, object: Id, emoji: ReactionEmoji): Promise<NoteReactions> {
    return this.change(board, person, object, async (transaction) => {
      const reaction = { emoji, cleared_in: null, restored_from: null };
      await transaction
        .insertInto('note_reaction')
        .values({ board_id: board, object_id: object, person_id: person, ...reaction })
        .onConflict((conflict) =>
          conflict.columns(['board_id', 'object_id', 'person_id']).doUpdateSet(reaction),
        )
        .execute();
    });
  }

  withdraw(board: Id, person: Id, object: Id): Promise<NoteReactions> {
    return this.change(board, person, object, async (transaction) => {
      await transaction
        .deleteFrom('note_reaction')
        .where('board_id', '=', board)
        .where('object_id', '=', object)
        .where('person_id', '=', person)
        .where('cleared_in', 'is', null)
        .execute();
    });
  }

  /**
   * Hides the reactions of everybody to these notes. Returns what brings them back. Locked and
   * protected notes keep theirs. Repeating an undone step leaves reactions given since then.
   */
  async clear(board: Id, person: Id, notes: readonly Id[], repeated?: Id): Promise<Id> {
    await this.access.require(board, person, 'edit_objects');
    const objects = await this.documents.read(board, (state) =>
      notes.filter((id) => {
        const note = state.objects.get(id);
        return note !== undefined && !note.props.locked && !note.props.protected;
      }),
    );
    const step = repeated ?? randomUUID();
    await this.access.change(board, person, 'edit_objects', async (transaction) => {
      // The rest of the contents cannot be cleared either.
      await refuseWhileIncognito(transaction, board, this.clock.now());
      await transaction
        .updateTable('note_reaction')
        .set({ cleared_in: step, restored_from: null })
        .where('board_id', '=', board)
        .where('object_id', '=', anyOf(objects))
        .where('cleared_in', 'is', null)
        .$if(repeated !== undefined, (query) => query.where('restored_from', '=', step))
        .execute();
    });
    this.bus.tellBoard(board, { type: 'reactions' });
    return step;
  }

  /** Whoever has reacted again since then keeps the new reaction. */
  async restore(board: Id, person: Id, step: Id): Promise<void> {
    await this.save(board, person, 'edit_objects', async (transaction) => {
      await transaction
        .updateTable('note_reaction')
        .set({ cleared_in: null, restored_from: step })
        .where('board_id', '=', board)
        .where('cleared_in', '=', step)
        .execute();
    });
  }

  private async change(
    board: Id,
    person: Id,
    object: Id,
    write: (transaction: Database) => Promise<void>,
  ): Promise<NoteReactions> {
    await this.access.require(board, person, 'react');
    await this.requireNote(board, object);
    await this.save(board, person, 'react', write);
    return summaryOf(object, await this.reactionsTo(board, object), person);
  }

  /** Without the lock of the board, because reactions never depend on each other. */
  private async save(
    board: Id,
    person: Id,
    action: BoardAction,
    write: (transaction: Database) => Promise<void>,
  ): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await this.access.require(board, person, action, transaction);
      await refuseWhileIncognito(transaction, board, this.clock.now());
      await write(transaction);
    });
    this.bus.tellBoard(board, { type: 'reactions' });
  }

  private reactionsTo(
    board: Id,
    object: Id,
  ): Promise<{ readonly person: Id; readonly emoji: ReactionEmoji }[]> {
    return this.database
      .selectFrom('note_reaction')
      .select(['person_id as person', 'emoji'])
      .where('board_id', '=', board)
      .where('object_id', '=', object)
      .where('cleared_in', 'is', null)
      .orderBy('person_id')
      .execute();
  }

  private async requireNote(board: Id, id: Id): Promise<void> {
    const { objects } = await this.documents.open(board);
    const isNote = objects.some((object) => object.id === id && object.kind === 'note');
    if (!isNote) throw new ProblemException('not_found');
  }
}

function summaryOf(
  object: Id,
  reactions: readonly { readonly person: Id; readonly emoji: ReactionEmoji }[],
  person: Id,
): NoteReactions {
  const counts: NoteReactions['counts'] = {};
  for (const { emoji } of reactions) counts[emoji] = (counts[emoji] ?? 0) + 1;
  return { object, counts, own: reactions.find((each) => each.person === person)?.emoji ?? null };
}

/** One parameter for all ids, because a statement takes only a limited number of parameters. */
function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}
