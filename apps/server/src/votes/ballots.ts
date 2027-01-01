import { Injectable } from '@nestjs/common';
import { can, type BoardObject, type Id, type PersonRole } from '@zukumi/model';
import { isVotable, type OwnVotes, type VoteChoice, type VoteInfo } from '@zukumi/model/service';
import { sql } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { isOver, type StoredVote } from './votes.ts';
import { needsOf } from '../needs.ts';

type Choice = OwnVotes['choices'][number];

interface Ballot {
  readonly transaction: Database;
  readonly vote: StoredVote;
  readonly person: Id;
  readonly objects: ReadonlyMap<Id, BoardObject>;
  /** Without objects that are gone. Their votes are free again. */
  readonly choices: readonly Choice[];
}

interface Asked {
  readonly board: Id;
  readonly vote: Id;
  readonly session: Session;
  readonly write: (ballot: Ballot) => Promise<readonly Choice[]>;
}

/** Objects with own votes that are missing in the contents read before. */
interface Unknown {
  readonly unknown: ReadonlySet<Id>;
}

interface BallotsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly bus: Bus;
}
export const ballotsNeeds = needsOf<BallotsNeeds>('Ballots', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  bus: Bus,
});

/** What single people vote for. Every answer is about the person who asks and nobody else. */
@Injectable()
export class Ballots {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly bus: Bus;

  constructor(@ballotsNeeds.injected { database, clock, access, documents, bus }: BallotsNeeds) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.bus = bus;
  }

  read(board: Id, vote: Id, session: Session): Promise<OwnVotes> {
    return this.withBallot(board, vote, session, ({ choices }) => Promise.resolve(choices));
  }

  /**
   * Sets the number of votes for one object. Whoever chose without knowing the votes that count by now
   * only gets those, because another tab may have given them.
   */
  async choose(
    board: Id,
    vote: Id,
    session: Session,
    { object, votes, before }: VoteChoice & { readonly object: Id },
  ): Promise<OwnVotes> {
    const own = await this.withBallot(board, vote, session, async (ballot) => {
      const { objects, choices, vote: rules } = ballot;
      await refuseDuringRound(ballot.transaction, board, this.clock.now());
      const others = choices.filter((choice) => choice.object !== object);
      const current = sumOf(choices) - sumOf(others);
      if (before !== undefined && before !== current) return choices;
      if (votes > 0) {
        // Votes for something that has left the frame can still be taken back, one by one.
        const isMore = votes > current;
        if (isMore && !isVotable(objects, object, rules.frame_id)) {
          throw new ProblemException('not_found');
        }
        if (votes > rules.per_object || sumOf(others) + votes > rules.per_person) {
          throw new ProblemException('no_votes_left');
        }
      }
      const chosen = votes === 0 ? others : [...others, { object, votes }];
      await replaceChoices(ballot, chosen);
      return chosen;
    });
    this.tellOtherTabs(board, session);
    return own;
  }

  async report(board: Id, vote: Id, session: Session, isDone: boolean): Promise<OwnVotes> {
    const own = await this.withBallot(
      board,
      vote,
      session,
      async ({ transaction, person, choices }) => {
        if (isDone) {
          await transaction
            .insertInto('vote_done')
            .values({ vote_id: vote, person_id: person })
            .onConflict((conflict) => conflict.doNothing())
            .execute();
        } else {
          await transaction
            .deleteFrom('vote_done')
            .where('vote_id', '=', vote)
            .where('person_id', '=', person)
            .execute();
        }
        return choices;
      },
    );
    this.tellOtherTabs(board, session);
    return own;
  }

  /** How many are done, out of the given people who may vote and everybody who is done. */
  async progress(
    board: Id,
    { id: vote, perPerson }: Pick<VoteInfo, 'id' | 'perPerson'>,
    present: readonly Id[],
  ): Promise<{ done: number; total: number }> {
    const rights = await this.access.rightsOf(board, [...new Set(present)]);
    const mayVote = [...rights]
      .filter(([, { right, isVisit }]) => can(right, 'vote') && !isVisit)
      .map(([person]) => person);
    const reported = await this.database
      .selectFrom('vote_done')
      .select('person_id as person')
      .where('vote_id', '=', vote)
      .execute();
    const choices = await this.database
      .selectFrom('vote_choice')
      .select(['person_id as person', 'object_id as object', 'votes'])
      .where('vote_id', '=', vote)
      .execute();
    const objects = await this.documents.existing(
      board,
      choices.map(({ object }) => object),
    );
    const given = Map.groupBy(
      choices.filter(({ object }) => objects.has(object)),
      ({ person }) => person,
    );
    const finished = [...given].filter(([, own]) => sumOf(own) >= perPerson);
    const done = new Set([
      ...reported.map(({ person }) => person),
      ...finished.map(([person]) => person),
    ]);
    return { done: done.size, total: new Set([...mayVote, ...done]).size };
  }

  private tellOtherTabs(board: Id, { person }: Session): void {
    this.bus.tellBoard(board, { type: 'own_votes', person: person.id });
  }

  /**
   * One after the other for each person, so that several tabs never give more votes than allowed. The
   * vote cannot be closed meanwhile.
   */
  private async withBallot(
    board: Id,
    vote: Id,
    session: Session,
    write: Asked['write'],
  ): Promise<OwnVotes> {
    await this.access.requireLasting(board, session.person.id, 'vote');
    const asked = { board, vote, session, write };
    let answer = await this.attempt(asked, new Set());
    while ('unknown' in answer) answer = await this.attempt(asked, answer.unknown);
    return answer;
  }

  /**
   * The contents are read before the lock, so another tab may have voted for something newer by then.
   * What is still missing after reading them again is gone.
   */
  private async attempt(
    { board, vote, session, write }: Asked,
    gone: ReadonlySet<Id>,
  ): Promise<OwnVotes | Unknown> {
    const { id: person } = session.person;
    const document = await this.documents.open(board);
    const objects = new Map(document.objects.map((object) => [object.id, object]));
    return this.database.transaction().execute(async (transaction) => {
      const stored = await transaction
        .selectFrom('vote')
        .selectAll()
        .where('id', '=', vote)
        .where('board_id', '=', board)
        .forShare()
        .executeTakeFirst();
      if (stored === undefined) throw new ProblemException('not_found');
      await sql`
        select pg_advisory_xact_lock(hashtextextended(${`${vote}/${person}`}, 0))
      `.execute(transaction);
      await this.access.requireLasting(board, person, 'vote', transaction);
      if (!stored.guests_may_vote && hasNoAccount(session.role))
        throw new ProblemException('forbidden');
      if (isOver(stored, this.clock.now())) throw new ProblemException('vote_over');

      const saved = await choicesOf(transaction, vote, person);
      const missing = saved.map(({ object }) => object).filter((object) => !objects.has(object));
      if (missing.some((object) => !gone.has(object))) return { unknown: new Set(missing) };
      const choices = saved.filter(({ object }) => objects.has(object));
      const chosen = await write({ transaction, vote: stored, person, objects, choices });
      const left = stored.per_person - sumOf(chosen);
      const hasReported = await isReported(transaction, vote, person);
      return { vote, choices: [...chosen], left, isDone: left === 0 || hasReported };
    });
  }
}

async function choicesOf(transaction: Database, vote: Id, person: Id): Promise<Choice[]> {
  return transaction
    .selectFrom('vote_choice')
    .select(['object_id as object', 'votes'])
    .where('vote_id', '=', vote)
    .where('person_id', '=', person)
    .orderBy('object_id')
    .execute();
}

/** Also removes votes for objects that are gone. Otherwise there were too many if one came back. */
async function replaceChoices(
  { transaction, vote: { id: vote }, person }: Ballot,
  choices: readonly Choice[],
): Promise<void> {
  await transaction
    .deleteFrom('vote_choice')
    .where('vote_id', '=', vote)
    .where('person_id', '=', person)
    .execute();
  if (choices.length === 0) return;
  await transaction
    .insertInto('vote_choice')
    .values(
      choices.map(({ object, votes }) => ({
        vote_id: vote,
        person_id: person,
        object_id: object,
        votes,
      })),
    )
    .execute();
}

async function isReported(transaction: Database, vote: Id, person: Id): Promise<boolean> {
  const row = await transaction
    .selectFrom('vote_done')
    .select('person_id')
    .where('vote_id', '=', vote)
    .where('person_id', '=', person)
    .executeTakeFirst();
  return row !== undefined;
}

function sumOf(choices: readonly Pick<Choice, 'votes'>[]): number {
  return choices.reduce((sum, { votes }) => sum + votes, 0);
}

/** They can come back under another name and vote again. */
function hasNoAccount(role: PersonRole): boolean {
  return role === 'link_guest';
}
