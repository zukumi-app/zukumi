import { randomUUID } from 'node:crypto';
import { can, type ClientMessage, type Id, type ServerMessage } from '@zukumi/model';
import type { WorkshopState } from '@zukumi/model/service';
import type { BoardHint } from '../bus/hints.ts';
import type { Clock } from '../clock.ts';
import type { BoardNumbers } from '../document/documents.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import type { Ballots } from '../votes/ballots.ts';
import type { Moderation } from './moderation.ts';
import type { WorkshopLook, Workshops } from './workshops.ts';

/** Several times before the moderator would count as away. */
const signOfLifeMs = 30_000;
/** Rare enough that nobody can tell from it who has just voted. */
const progressMs = 5_000;

type VoteProgress = Extract<ServerMessage, { type: 'vote_progress' }>;

export interface WorkshopRoomContext {
  readonly ballots: Ballots;
  readonly clock: Clock;
  readonly moderation: Moderation;
  readonly workshops: Workshops;
  /** Runs something nobody waits for. */
  inBackground: (task: () => Promise<void>) => void;
}

interface SentProgress {
  readonly message: VoteProgress;
  readonly at: number;
}

/** Shows everybody on one board the same workshop, except for steps about something hidden. */
export class WorkshopRoom implements RoomExtension {
  readonly accepts = ['summon'] as const;
  /** Recognises own hints, which come back from the bus. */
  private readonly instance = randomUUID();
  /** What everybody here has been told. */
  private known: WorkshopLook | null = null;
  /** Whether the people here may moderate. Only asked while it makes a difference. */
  private moderating: ReadonlyMap<Id, boolean> = new Map();
  /** Of the rights the known state was read with. */
  private accessVersion: number | null = null;
  private lane: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;
  private signOfLife: { readonly person: Id; readonly at: number } | null = null;
  private progress: SentProgress | null = null;

  private readonly room: ExtendedRoom;
  private readonly context: WorkshopRoomContext;

  constructor(room: ExtendedRoom, context: WorkshopRoomContext) {
    this.room = room;
    this.context = context;
  }

  async greeted(connection: Connection): Promise<void> {
    // Whoever comes back may have lost the right to moderate meanwhile.
    if (this.known === null || this.hasHiddenSteps(this.known)) await this.refresh();
    if (this.known === null) return;
    connection.send(this.messageWith(this.stateFor(connection, this.known)));
    if (this.progress !== null) connection.send(this.progress.message);
  }

  async receive(connection: Connection, message: ClientMessage): Promise<void> {
    // The browser offers it only to whoever has control, so a refusal needs no answer.
    if (message.type !== 'summon' || !can(connection.right, 'edit_objects')) return;
    const { moderation } = this.context;
    if (!(await moderation.hasControl(this.room.board, connection.account))) return;
    const summons = { by: connection.session.person, view: message.view };
    this.room.broadcast({ type: 'summoned', ...summons });
    this.room.publish({ type: 'summoned', instance: this.instance, ...summons });
  }

  hint(hint: BoardHint): void {
    if (hint.type === 'workshop') {
      if (this.known !== null && hint.version <= this.known.state.version) return;
      this.context.inBackground(() => this.refresh());
    } else if (hint.type === 'summoned') {
      const { instance, ...message } = hint;
      if (instance !== this.instance) this.room.broadcast(message);
    } else if (hint.type === 'moderation_requested') {
      for (const connection of this.connectionsOfModerator()) connection.send(hint);
    } else if (hint.type === 'own_votes') {
      for (const connection of this.connectionsOf(hint.person)) {
        connection.send({ type: 'changed', area: 'own_votes' });
      }
    }
  }

  async compare({ workshopVersion, accessVersion }: BoardNumbers): Promise<void> {
    if (this.known === null) return;
    const now = this.context.clock.now().getTime();
    const { state, changesAt } = this.known;
    // The moderator may have lost the right to moderate, which ends the control over the workshop.
    const hasNewRights = accessVersion !== this.accessVersion;
    const hasChanged = workshopVersion > state.version || (changesAt !== null && now >= changesAt);
    // Somebody has come while the state was being read.
    const isAnybodyNew = [...this.room.connections].some((each) => !this.knowsWhatToTell(each));
    if (hasChanged || hasNewRights || isAnybodyNew) await this.refresh();
    this.accessVersion = accessVersion;
    await this.reportModerator(now);
    await this.reportProgress(now);
  }

  /** Each browser works out itself what its person may do, but not what is hidden from them. */
  rightChanged({ account }: Connection): void {
    if (this.known === null) return;
    const { state } = this.known;
    if (account !== state.moderator?.person.id && !this.hasHiddenSteps(this.known)) return;
    this.context.inBackground(() => this.refresh());
  }

  left(): void {
    // Without further signs of life, the moderator counts as away after a while.
  }

  close(): void {
    this.known = null;
  }

  /** A read that has already begun may miss the change, so another one follows. */
  private refresh(): Promise<void> {
    this.queued ??= this.lane.then(() => {
      this.queued = null;
      return this.read();
    });
    this.lane = this.queued.catch(() => undefined);
    return this.queued;
  }

  private async read(): Promise<void> {
    const before = this.known;
    const known = await this.context.workshops.lookAt(this.room.board);
    const moderating = await this.whoModerates(known);
    const hadModerated = this.moderating;
    this.known = known;
    this.moderating = moderating;
    // Whoever comes now should not hear about a vote that has ended.
    if (this.openVote()?.id !== this.progress?.message.vote) this.progress = null;
    // Whoever is greeted gets the first one.
    if (before === null) return;
    const hasChanged =
      !isSame(before.state, known.state) || !isSame(before.openState, known.openState);
    for (const connection of this.room.connections) {
      const { account, phase } = connection;
      if (phase === 'waiting') continue;
      if (hasChanged || hadModerated.get(account) !== moderating.get(account)) {
        connection.send(this.messageWith(this.stateFor(connection, known)));
      }
    }
  }

  private async whoModerates(known: WorkshopLook): Promise<ReadonlyMap<Id, boolean>> {
    if (!this.hasHiddenSteps(known)) return new Map();
    const { board, connections } = this.room;
    const accounts = [...new Set([...connections].map(({ account }) => account))];
    const moderators = await this.context.moderation.moderatorsAmong(board, accounts);
    return new Map(accounts.map((account) => [account, moderators.has(account)]));
  }

  private hasHiddenSteps({ state, openState }: WorkshopLook): boolean {
    return state !== openState;
  }

  private knowsWhatToTell({ account }: Connection): boolean {
    return this.known === null || !this.hasHiddenSteps(this.known) || this.moderating.has(account);
  }

  /** Whoever has only just come counts as somebody who may not moderate. */
  private stateFor({ account }: Connection, { state, openState }: WorkshopLook): WorkshopState {
    return this.moderating.get(account) === true ? state : openState;
  }

  private async reportModerator(now: number): Promise<void> {
    const moderator = this.known?.state.moderator ?? null;
    if (moderator === null || this.connectionsOfModerator().length === 0) return;
    const { person, isAway } = moderator;
    const last = this.signOfLife?.person === person.id ? this.signOfLife.at : -Infinity;
    if (!isAway && now - last < signOfLifeMs) return;
    this.signOfLife = { person: person.id, at: now };
    await this.context.moderation.keepPresent(this.room.board, person.id);
  }

  private async reportProgress(now: number): Promise<void> {
    const vote = this.openVote();
    if (vote === null) {
      this.progress = null;
      return;
    }
    const last = this.progressOf(vote.id);
    if (last !== null && now - last.at < progressMs) return;
    const { done, total } = await this.context.ballots.progress(
      this.room.board,
      vote,
      this.voters(vote.guestsMayVote),
    );
    // It may have ended meanwhile.
    if (this.openVote()?.id !== vote.id) return;
    const message = { type: 'vote_progress', vote: vote.id, done, total } as const;
    this.progress = { message, at: now };
    const isKnown = last?.message.done === done && last.message.total === total;
    if (!isKnown) this.room.broadcast(message);
  }

  private progressOf(vote: Id): SentProgress | null {
    return this.progress?.message.vote === vote ? this.progress : null;
  }

  private voters(guestsMayVote: boolean): Id[] {
    return this.room
      .everyone()
      .filter(({ label }) => guestsMayVote || label !== 'guest')
      .map(({ account }) => account);
  }

  private openVote(): WorkshopState['vote'] {
    const vote = this.known?.state.vote ?? null;
    return vote?.result === null ? vote : null;
  }

  private connectionsOfModerator(): Connection[] {
    const moderator = this.known?.state.moderator ?? null;
    return moderator === null ? [] : this.connectionsOf(moderator.person.id);
  }

  private connectionsOf(person: Id): Connection[] {
    return [...this.room.connections].filter(
      ({ account, phase }) => account === person && phase === 'live',
    );
  }

  /** The time has to be the current one, because browsers set their clocks by it. */
  private messageWith(state: WorkshopState): ServerMessage {
    const serverTime = this.context.clock.now().toISOString();
    return { type: 'workshop', state: { ...state, serverTime } };
  }
}

function isSame(one: WorkshopState, other: WorkshopState): boolean {
  const withoutTime = (state: WorkshopState) => JSON.stringify({ ...state, serverTime: null });
  return withoutTime(one) === withoutTime(other);
}
