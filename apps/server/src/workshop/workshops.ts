import { Inject, Injectable } from '@nestjs/common';
import {
  can,
  changeTime,
  endingIn,
  isGuest,
  type AgendaStep,
  type FacilitatorsChange,
  type Id,
  type NextStep,
  type PersonRef,
  type Point,
  type TimeChange,
  type WorkshopPatch,
  type WorkshopState,
} from '@zukumi/model';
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
import { changeVoteTime, latestVoteOf, startVote, Votes } from '../votes/votes.ts';
import type { Turns } from './tables.ts';
import { awayFrom, Moderation } from './moderation.ts';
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

type Timer = NonNullable<WorkshopState['timer']>;

/** Nobody has to remember to take the right to edit back. */
const longestOpeningMs = 24 * 60 * 60 * 1000;

/** Behind the last step. */
const noStep = {
  id: null,
  brief: '',
  frame: null,
  durationMs: null,
  tools: null,
  activity: { type: 'open' },
} as const satisfies Omit<AgendaStep, 'id'> & { id: null };

type Step = AgendaStep | typeof noStep;

/** The state at one moment, and from when on it is another one without any change. */
export interface WorkshopLook {
  readonly state: WorkshopState;
  readonly changesAt: number | null;
}

/** The workshop of a board: moderator, brief, timer, agenda, turns and presentation. */
@Injectable()
export class Workshops {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Moderation) private readonly moderation: Moderation,
    @Inject(Votes) private readonly votes: Votes,
    @Inject(Rounds) private readonly rounds: Rounds,
  ) {}

  async stateOf(board: Id): Promise<WorkshopState> {
    const { state } = await this.lookAt(board);
    return state;
  }

  /** The same for everyone on the board. */
  async lookAt(board: Id): Promise<WorkshopLook> {
    const known = await this.read(board);
    const { version, mode, workshop, moderator, steps, named, people, round, vote } = known;
    const [voteInfo] = await this.votes.describe(board, vote === null ? [] : [vote]);
    const now = this.clock.now();
    const refsOf = (ids: readonly Id[]) => ids.flatMap((id) => people.get(id)?.ref ?? []);
    const { brief, tools, current_step: current, open_until: openUntil } = workshop;
    const { presentation, turns, moderator_seen_at: seenAt } = workshop;
    const [moderating] = refsOf(moderator === null ? [] : [moderator.id]);
    const [presenter] = refsOf(presentation === null ? [] : [presentation.presenter]);
    const state = {
      version,
      serverTime: now.toISOString(),
      moderator:
        moderator === null || moderating === undefined
          ? null
          : { person: moderating, isAway: moderator.isAway },
      facilitators: { mode, named },
      isOpenForEditing: openUntil !== null && openUntil > now,
      brief,
      tools,
      timer: timerOf(workshop),
      agenda: { current, steps },
      round,
      incognito: known.incognito && describeIncognito(known.incognito),
      vote: voteInfo ?? null,
      presentation:
        presentation === null || presenter === undefined
          ? null
          : { presenter, frame: presentation.frame },
      turns: turns === null ? null : turnsOf(turns, refsOf),
    };
    const coming = [
      seenAt === null ? 0 : awayFrom(seenAt),
      openUntil?.getTime() ?? 0,
      Date.parse(round?.shownAt ?? now.toISOString()),
      Date.parse(state.incognito?.endsAt ?? now.toISOString()),
    ].filter((moment) => moment > now.getTime());
    return { state, changesAt: coming.length === 0 ? null : Math.min(...coming) };
  }

  /** Asks the moderator for the control. Without the bus nobody would learn about it. */
  async requestModeration(board: Id, session: Session): Promise<void> {
    await this.moderation.requireModerating(board, session);
    if (!this.bus.isUp) throw new ProblemException('unavailable');
    this.bus.tellBoard(board, { type: 'moderation_requested', by: session.person });
  }

  async change(board: Id, session: Session, patch: WorkshopPatch): Promise<void> {
    const { brief, tools, turns, presentation, isOpenForEditing } = patch;
    await this.moderation.control(board, session, async (moderated) => {
      const { transaction, now, right, workshop } = moderated;
      if (turns) {
        await this.requireOnBoard(transaction, board, turns.people, workshop.turns?.people);
      }
      if (presentation !== undefined && presentation?.takesOver !== true) {
        await refuseWhileOthersPresent(transaction, workshop, session, now);
      }
      if (isOpenForEditing !== undefined) {
        if (!can(right, 'manage_access')) throw new ProblemException('forbidden');
        await countAccessChange(transaction, board);
      }
      await changeWorkshop(transaction, board, {
        ...(brief !== undefined && { brief }),
        ...(tools !== undefined && { tools: jsonOf(tools) }),
        ...(turns !== undefined && { turns: jsonOf(turns) }),
        ...(presentation !== undefined && {
          presentation: jsonOf(
            presentation && { frame: presentation.frame, presenter: session.person.id },
          ),
        }),
        ...(isOpenForEditing !== undefined && {
          open_until: isOpenForEditing ? new Date(now.getTime() + longestOpeningMs) : null,
        }),
      });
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
      await replaceSteps(transaction, board, steps);
      if (steps.some(({ id }) => id === workshop.current_step)) return;
      await changeWorkshop(transaction, board, { current_step: null });
    });
  }

  /** Starts the step behind the given one. Behind the last one, the agenda is over. */
  async startNextStep(board: Id, session: Session, { from, center }: NextStep): Promise<void> {
    await this.moderation.requireModerating(board, session);
    const { next: expected } = stepsAround(await stepsOf(this.database, board), from);
    const shown = await this.frameToPresent(board, expected);
    const begin = await this.prepareRound(board, expected, center);
    await this.moderation.control(board, session, async ({ transaction, now, workshop }) => {
      const steps = await stepsOf(transaction, board);
      const { done, next } = stepsAround(steps, from);
      const isAsExpected = JSON.stringify(next) === JSON.stringify(expected);
      if (workshop.current_step !== from || steps.length === 0 || !isAsExpected) {
        throw new ProblemException('step_changed');
      }
      // Only the moderator decides when the notes appear, so going on never does it in passing.
      await refuseDuringRound(transaction, board, now);
      if (done?.activity.type === 'vote') {
        await changeVoteTime(transaction, board, 'end', now);
      }
      await changeWorkshop(transaction, board, {
        current_step: next.id,
        brief: next.brief === '' ? null : next.brief,
        tools: jsonOf(next.tools),
        presentation: jsonOf(
          shown === null ? null : { frame: shown, presenter: session.person.id },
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
      const [first] = frames.toSorted((a, b) =>
        a.props.position + a.id < b.props.position + b.id ? -1 : 1,
      );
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
  private async read(board: Id) {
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
          round: await infoOf(transaction, board, this.clock.now()),
          incognito: await incognitoMode(transaction, board, this.clock.now()),
          vote: await latestVoteOf(transaction, board),
          steps: await stepsOf(transaction, board),
          named: await facilitatorsOf(transaction, board),
          people: await knownPeople(
            transaction,
            shown.filter((id) => typeof id === 'string'),
            this.clock.now(),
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

/** People who no longer exist are left out, and it stays the turn of the same person. */
function turnsOf(
  { people, position }: Turns,
  refsOf: (ids: readonly Id[]) => PersonRef[],
): WorkshopState['turns'] {
  const known = refsOf(people);
  const before = refsOf(people.slice(0, position)).length;
  return known.length === 0
    ? null
    : { people: known, position: Math.min(before, known.length - 1) };
}

/** The step with the given id and the one behind it. */
function stepsAround(
  steps: readonly AgendaStep[],
  id: Id | null,
): { done: AgendaStep | undefined; next: Step } {
  const index = steps.findIndex((step) => step.id === id);
  return { done: steps[index], next: steps[index + 1] ?? noStep };
}

/** A round has already begun on its own. */
async function startActivity(
  transaction: Database,
  board: Id,
  { activity, frame, durationMs }: Step,
  start: { readonly by: Id; readonly at: Date },
): Promise<void> {
  switch (activity.type) {
    case 'vote':
      await startVote(
        transaction,
        board,
        { ...activity.settings, frame, durationMs, endsAt: null },
        start,
      );
      break;
    case 'hidden':
      break;
    case 'open':
    case 'show':
      if (durationMs === null) return;
      await changeWorkshop(transaction, board, columnsOf(timerFor(durationMs, start.at)));
  }
}

function timerFor(durationMs: number, now: Date): Timer {
  return { durationMs, ...endingIn(durationMs, now.getTime()) };
}

function timerOf(workshop: StoredWorkshop): Timer | null {
  const { timer_duration_ms: durationMs, timer_ends_at: endsAt } = workshop;
  if (durationMs === null) return null;
  return {
    durationMs,
    endsAt: endsAt?.toISOString() ?? null,
    remainingMs: workshop.timer_remaining_ms,
  };
}

function columnsOf({
  durationMs,
  endsAt,
  remainingMs,
}: Timer): Pick<StoredWorkshop, keyof typeof withoutTimer> {
  return {
    timer_duration_ms: durationMs,
    timer_ends_at: endsAt === null ? null : new Date(endsAt),
    timer_remaining_ms: remainingMs,
  };
}

function jsonOf(value: object | null): string | null {
  return value === null ? null : JSON.stringify(value);
}

/** Everybody connected checks the own right again. */
async function countAccessChange(transaction: Database, board: Id): Promise<void> {
  await transaction
    .updateTable('board')
    .set((builder) => ({ access_version: builder('access_version', '+', 1) }))
    .where('id', '=', board)
    .execute();
}
