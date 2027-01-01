import { Injectable } from '@nestjs/common';
import { can, compareFrames, isGuest, type Id, type Point } from '@zukumi/model';
import {
  changeTime,
  type AgendaStep,
  type FacilitatorsChange,
  type NextStep,
  type PersonRef,
  type TimeChange,
  type WorkshopPatch,
  type WorkshopState,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import {
  changeRoundTime,
  describeIncognito,
  incognitoMode,
  infoOf,
  refuseDuringRound,
} from '../rounds/round-store.ts';
import { Rounds, type StartRound } from '../rounds/rounds.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { changeVoteTime, latestVoteOf, Votes } from '../votes/votes.ts';
import { hiddenIds } from '../withheld/withheld-store.ts';
import { startActivity, stepsAround, type Step } from './agenda-steps.ts';
import { Moderation } from './moderation.ts';
import {
  columnsOf,
  columnsOfPatch,
  jsonOf,
  moderatorOf,
  nextChange,
  presentationOf,
  presentedBy,
  timerFor,
  timerOf,
  turnsOf,
} from './workshop-look.ts';
import {
  changeWorkshop,
  countWorkshopChange,
  emptyWorkshop,
  facilitatorsOf,
  replaceFacilitators,
  replaceSteps,
  settingsOf,
  stepsOf,
  withoutTimer,
  workshopOf,
  type StoredWorkshop,
} from './workshop-store.ts';
import { withContentsKept, withoutHiddenFrames } from './withheld-steps.ts';
import { needsOf } from '../needs.ts';

/** The state at one moment, and from when on it is another one without any change. */
export interface WorkshopLook {
  /** For whoever may moderate. */
  readonly state: WorkshopState;
  /** For everybody else. The same one unless the agenda leads to something hidden. */
  readonly openState: WorkshopState;
  readonly changesAt: number | null;
}

interface WorkshopsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly bus: Bus;
  readonly documents: Documents;
  readonly moderation: Moderation;
  readonly votes: Votes;
  readonly rounds: Rounds;
}
export const workshopsNeeds = needsOf<WorkshopsNeeds>('Workshops', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  bus: Bus,
  documents: Documents,
  moderation: Moderation,
  votes: Votes,
  rounds: Rounds,
});

/** The workshop of a board: moderator, brief, timer, agenda, turns and presentation. */
@Injectable()
export class Workshops {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly bus: Bus;
  private readonly documents: Documents;
  private readonly moderation: Moderation;
  private readonly votes: Votes;
  private readonly rounds: Rounds;

  constructor(
    @workshopsNeeds.injected
    { database, clock, access, bus, documents, moderation, votes, rounds }: WorkshopsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.bus = bus;
    this.documents = documents;
    this.moderation = moderation;
    this.votes = votes;
    this.rounds = rounds;
  }

  stateFor(board: Id, { person }: Session): Promise<WorkshopState> {
    return this.access.answer(board, person.id, 'view', async () => {
      const { state, openState } = await this.lookAt(board);
      if (state === openState) return state;
      return (await this.moderation.mayStillModerate(board, person.id)) ? state : openState;
    });
  }

  async lookAt(board: Id): Promise<WorkshopLook> {
    // What the database tells is no newer than this. Judged by a later time, something could seem to be
    // over although what follows it has been saved meanwhile.
    const now = this.clock.now();
    const known = await this.read(board, now);
    const { version, mode, workshop, moderator, steps, named, people, round, vote } = known;
    const [voteInfo] = await this.votes.describe(board, vote === null ? [] : [vote]);
    const refsOf = (ids: readonly Id[]): PersonRef[] =>
      ids.flatMap((id) => people.get(id)?.ref ?? []);
    const { brief, tools, turns, current_step: current, open_until: openUntil } = workshop;
    const state = {
      version,
      serverTime: this.clock.now().toISOString(),
      moderator: moderatorOf(moderator, refsOf),
      facilitators: { mode, named },
      isOpenForEditing: openUntil !== null && openUntil > now,
      brief,
      tools,
      timer: timerOf(workshop),
      agenda: { current, steps },
      round,
      incognito: known.incognito === null ? null : describeIncognito(known.incognito),
      vote: voteInfo ?? null,
      presentation: presentationOf(workshop.presentation, refsOf),
      turns: turns === null ? null : turnsOf(turns, refsOf),
    };
    const openSteps = withoutHiddenFrames(steps, known.hidden);
    return {
      state,
      openState:
        openSteps === steps ? state : { ...state, agenda: { current, steps: [...openSteps] } },
      changesAt: nextChange(state, workshop, now.getTime()),
    };
  }

  /** Asks the moderator for the control. Without the bus nobody would learn about it. */
  async requestModeration(board: Id, session: Session): Promise<void> {
    await this.moderation.requireModerating(board, session);
    if (!this.bus.isUp) throw new ProblemException('unavailable');
    this.bus.tellBoard(board, { type: 'moderation_requested', by: session.person });
  }

  async change(board: Id, session: Session, patch: WorkshopPatch): Promise<void> {
    const { turns, presentation, isOpenForEditing } = patch;
    await this.moderation.control(board, session, async (moderated) => {
      const { transaction, now, right, workshop } = moderated;
      if (turns !== undefined && turns !== null) {
        await this.requireOnBoard(transaction, board, turns.people, workshop.turns?.people);
      }
      if (presentation !== undefined && presentation?.takesOver !== true) {
        await refuseWhileOthersPresent(transaction, workshop, session, now);
      }
      if (isOpenForEditing !== undefined) {
        if (!can(right, 'manage_access')) throw new ProblemException('forbidden');
        await countAccessChange(transaction, board);
      }
      await changeWorkshop(
        transaction,
        board,
        columnsOfPatch(
          patch,
          { presenter: session.person.id, running: workshop.presentation },
          now,
        ),
      );
    });
    if (isOpenForEditing !== undefined) this.bus.tellBoard(board, { type: 'access' });
  }

  async startTimer(board: Id, session: Session, durationMs: number): Promise<void> {
    await this.moderation.control(board, session, ({ transaction, now }) =>
      changeWorkshop(transaction, board, columnsOf(timerFor(durationMs, now))),
    );
  }

  async removeTimer(board: Id, session: Session): Promise<void> {
    await this.moderation.control(board, session, ({ transaction }) =>
      changeWorkshop(transaction, board, withoutTimer),
    );
  }

  /** Of the round, otherwise of the timer, otherwise of the open vote. */
  async changeTime(board: Id, session: Session, change: TimeChange): Promise<void> {
    await this.moderation.control(board, session, async ({ transaction, now, workshop }) => {
      if (await changeRoundTime(transaction, board, change, now)) return;
      const timer = timerOf(workshop);
      if (timer !== null) {
        const changed = changeTime(timer, change, now.getTime());
        await changeWorkshop(transaction, board, columnsOf(changed));
      } else if (!(await changeVoteTime(transaction, board, change, now))) {
        throw new ProblemException('nothing_running');
      }
    });
  }

  /** Can be prepared while somebody else moderates. */
  async replaceAgenda(
    board: Id,
    session: Session,
    knownVersion: number,
    steps: readonly AgendaStep[],
  ): Promise<void> {
    await this.moderation.prepare(board, session, async ({ transaction, version, workshop }) => {
      if (version !== knownVersion) throw new ProblemException('version_mismatch');
      const saved = await stepsOf(transaction, board);
      const hidden = await hiddenIds(transaction, board);
      await replaceSteps(transaction, board, withContentsKept(steps, saved, hidden));
      if (steps.some(({ id }) => id === workshop.current_step)) return;
      await changeWorkshop(transaction, board, { current_step: null });
    });
  }

  /** Starts the step behind the given one or the chosen one. Behind the last one, the agenda is over. */
  async startNextStep(board: Id, session: Session, { from, to, center }: NextStep): Promise<void> {
    await this.moderation.requireModerating(board, session);
    const { next: expected } = stepsAround(await stepsOf(this.database, board), from, to);
    const shown = await this.frameToPresent(board, expected);
    const begin = await this.prepareRound(board, expected, center);
    await this.moderation.control(board, session, async ({ transaction, now, workshop }) => {
      const steps = await stepsOf(transaction, board);
      const { done, next } = stepsAround(steps, from, to);
      const isAsExpected = JSON.stringify(next) === JSON.stringify(expected);
      if (workshop.current_step !== from || !isAsExpected) {
        throw new ProblemException('step_changed');
      }
      // Only the moderator decides when the notes appear, so going on never does it in passing.
      if (to !== null) await refuseDuringRound(transaction, board, now);
      if (done?.activity.type === 'vote' || to === null) {
        await changeVoteTime(transaction, board, 'end', now);
      }
      await changeWorkshop(transaction, board, {
        current_step: next.id,
        brief: next.brief === '' ? null : next.brief,
        tools: jsonOf(next.tools),
        presentation: jsonOf(
          shown === null ? null : presentedBy(session.person.id, shown, workshop.presentation),
        ),
        ...withoutTimer,
      });
      const start = { by: session.person.id, at: now };
      await begin?.(transaction, start);
      await startActivity(transaction, board, next, start);
    });
  }

  private async prepareRound(
    board: Id,
    { activity, durationMs }: Step,
    center: Point | undefined,
  ): Promise<StartRound | null> {
    if (activity.type !== 'hidden') return null;
    if (center === undefined) throw new ProblemException('invalid_request');
    return this.rounds.prepareStart(board, { ...activity.settings, durationMs, center });
  }

  /**
   * The frame of the step, or the first one if there is none. Reads the board, which would take too
   * long under its lock.
   */
  private async frameToPresent(board: Id, { activity, frame }: Step): Promise<Id | null> {
    if (activity.type !== 'show') return null;
    return this.documents.read(board, ({ objects }) => {
      const frames = [...objects.values()].filter((object) => object.kind === 'frame');
      const [first] = frames.toSorted(compareFrames);
      return frames.find(({ id }) => id === frame)?.id ?? first?.id ?? null;
    });
  }

  /** Hands the moderation over or takes it over. */
  async changeModerator(board: Id, session: Session, person: Id): Promise<void> {
    await this.moderation.control(board, session, async ({ transaction, now }) => {
      const role = (await knownPeople(transaction, [person], now)).get(person)?.role;
      if (role === undefined) throw new ProblemException('invalid_request');
      const right = await this.access.rightFor(board, person, transaction);
      const candidate = { id: person, right, isGuest: isGuest(role) };
      if (!(await this.moderation.isAllowed(board, candidate, transaction))) {
        throw new ProblemException('invalid_request');
      }
      await changeWorkshop(transaction, board, { moderator_id: person, moderator_seen_at: now });
    });
  }

  /** Leaves the prepared agenda, so that the workshop can take place again. */
  async finish(board: Id, session: Session): Promise<void> {
    const wasOpen = await this.moderation.control(
      board,
      session,
      async ({ transaction, now, workshop }) => {
        // Nobody would be left to decide when the notes appear.
        await refuseDuringRound(transaction, board, now);
        await changeWorkshop(transaction, board, emptyWorkshop);
        if (workshop.open_until === null) return false;
        await countAccessChange(transaction, board);
        return true;
      },
    );
    if (wasOpen) this.bus.tellBoard(board, { type: 'access' });
  }

  async changeFacilitators(
    board: Id,
    { person }: Session,
    { mode, named }: FacilitatorsChange,
  ): Promise<void> {
    const version = await this.access.change(
      board,
      person.id,
      'manage_access',
      async (transaction) => {
        const known = await facilitatorsOf(transaction, board);
        await this.requireOnBoard(transaction, board, named, known);
        await replaceFacilitators(transaction, board, named);
        await transaction
          .updateTable('board')
          .set({ moderation: mode })
          .where('id', '=', board)
          .execute();
        return countWorkshopChange(transaction, board);
      },
    );
    this.moderation.announce(board, version);
  }

  /** From one moment, so that the version fits the content. */
  private async read(board: Id, now: Date) {
    return this.database
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (transaction) => {
        const settings = await settingsOf(transaction, board);
        const workshop = await workshopOf(transaction, board);
        const { moderator_id: moderator, presentation, turns } = workshop;
        const shown = [moderator, presentation?.presenter, ...(turns?.people ?? [])];
        return {
          ...settings,
          workshop,
          moderator: await this.moderation.moderatorOf(board, workshop, transaction),
          round: await infoOf(transaction, board, now),
          incognito: await incognitoMode(transaction, board, now),
          vote: await latestVoteOf(transaction, board),
          steps: await stepsOf(transaction, board),
          hidden: await hiddenIds(transaction, board),
          named: await facilitatorsOf(transaction, board),
          people: await knownPeople(
            transaction,
            shown.filter((id) => typeof id === 'string'),
            now,
          ),
        };
      });
  }

  /** Whoever was named before may stay, also after losing access. */
  private async requireOnBoard(
    transaction: Database,
    board: Id,
    people: readonly Id[],
    known: readonly Id[] = [],
  ): Promise<void> {
    const added = people.filter((person) => !known.includes(person));
    const rights = await this.access.rightsOf(board, added, transaction);
    if ([...rights.values()].some(({ right }) => !can(right, 'view'))) {
      throw new ProblemException('invalid_request');
    }
  }
}

/** Nobody turns the pages of somebody else in passing. Whoever no longer exists stands in nobody's way. */
async function refuseWhileOthersPresent(
  transaction: Database,
  { presentation }: StoredWorkshop,
  { person }: Session,
  now: Date,
): Promise<void> {
  if (presentation === null || presentation.presenter === person.id) return;
  const { presenter } = presentation;
  if (!(await knownPeople(transaction, [presenter], now)).has(presenter)) return;
  throw new ProblemException('somebody_presents');
}

/** Everybody connected checks the own right again. */
async function countAccessChange(transaction: Database, board: Id): Promise<void> {
  await transaction
    .updateTable('board')
    .set((builder) => ({ access_version: builder('access_version', '+', 1) }))
    .where('id', '=', board)
    .execute();
}
