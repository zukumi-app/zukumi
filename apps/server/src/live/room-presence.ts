import type { Id, Presence, PresentPerson } from '@zukumi/model';
import type { BoardHint } from '../bus/hints.ts';
import { nothingShown } from './connection.ts';
import { Bundle, type PresenceMessage } from './presence-bundle.ts';

const bundleMs = 50;
const silentInstanceMs = 10_000;

export interface PresenceOutlets {
  /** To everybody connected to this instance. */
  broadcast: (message: PresenceMessage) => void;
  /** To the other instances. */
  publish: (hint: BoardHint) => void;
  /** Whether nobody may learn who works on an object, because it is hidden or has no name. */
  isKeptBack: (object: Id) => boolean;
}

/**
 * Who is on a board and what they are doing. Never stored. Sends at most one bundle per interval, as
 * one message for all: with 100 people, single messages would be a hundred times as many.
 */
export class RoomPresence {
  private readonly people = new Map<Id, PresentPerson>();
  private readonly local = new Set<Id>();
  private readonly remote = new Map<Id, { heardAt: number; connections: Set<Id> }>();
  private readonly forHere = new Bundle();
  private readonly forOthers = new Bundle();
  private timer: NodeJS.Timeout | undefined;
  private sentAt = -bundleMs;
  private hasQuiet = false;

  private readonly instance: Id;
  private readonly outlets: PresenceOutlets;
  private readonly now: () => number;

  constructor(instance: Id, outlets: PresenceOutlets, now: () => number = () => performance.now()) {
    this.instance = instance;
    this.outlets = outlets;
    this.now = now;
  }

  /** Lets the other instances report their people at once. */
  askOthers(): void {
    this.outlets.publish({ type: 'who' });
  }

  everyone(): PresentPerson[] {
    return [...this.people.values()];
  }

  /** People connected to this instance. */
  own(): PresentPerson[] {
    return this.everyone().filter(({ connection }) => this.local.has(connection));
  }

  has(connection: Id): boolean {
    return this.local.has(connection);
  }

  join(person: PresentPerson): void {
    this.local.add(person.connection);
    this.people.set(person.connection, person);
    this.forHere.join(person.connection);
    this.forOthers.join(person.connection);
    this.schedule();
  }

  get isQuiet(): boolean {
    return this.hasQuiet;
  }

  /**
   * While quiet, not even the moment of a movement leaves this instance. What was known before is
   * forgotten, also about others, because they may learn of the quiet later. Only raised hands stay,
   * because they say nothing about a place. Afterwards the others are asked again, because their
   * answers may have come during the quiet, and whoever rests would stay unknown for seconds.
   */
  setQuiet(isQuiet: boolean): void {
    const wasQuiet = this.hasQuiet;
    this.hasQuiet = isQuiet;
    if (isQuiet) {
      for (const person of this.everyone()) this.correct(person, quietly(person.presence));
    } else if (wasQuiet) {
      this.askOthers();
    }
  }

  /** Has to be called whenever objects have left the board. */
  forgetGone(): void {
    for (const person of this.everyone())
      this.correct(person, this.withoutKeptBack(person.presence));
  }

  /** A raised hand stays up, whatever else the person does. */
  change(connection: Id, presence: Presence): void {
    if (this.hasQuiet) return;
    const handRaisedAt = this.people.get(connection)?.presence.handRaisedAt;
    this.replace(connection, {
      ...presence,
      ...(handRaisedAt !== undefined && { handRaisedAt }),
    });
  }

  /** Raising it twice keeps the first time, because the time decides about the order. */
  changeHand(connection: Id, raisedAt: string | null): void {
    const before = this.people.get(connection)?.presence;
    if (before === undefined || !this.local.has(connection)) return;
    const { handRaisedAt, ...presence } = before;
    if ((handRaisedAt === undefined) === (raisedAt === null)) return;
    this.replace(connection, {
      ...presence,
      ...(raisedAt !== null && { handRaisedAt: raisedAt }),
    });
  }

  /** Has to be called when somebody here may no longer edit. Everything else they show stays. */
  stopEditing(connection: Id): void {
    const person = this.people.get(connection);
    if (person === undefined || !this.local.has(connection)) return;
    this.correct(person, withoutEditing(person.presence));
  }

  leave(connection: Id): void {
    if (!this.local.delete(connection)) return;
    this.people.delete(connection);
    this.forHere.leave(connection);
    this.forOthers.leave(connection);
    this.schedule();
  }

  receive(hint: BoardHint): void {
    if (hint.type === 'who') this.publishOwn();
    if (hint.type === 'people' && hint.instance !== this.instance) {
      this.replaceRemote(hint.instance, hint.people);
    }
    if (hint.type === 'presence' && hint.instance !== this.instance) this.changeRemote(hint);
  }

  /** Has to be called regularly, more often than instances count as silent. */
  beat(): void {
    this.publishOwn();
    for (const [instance, { heardAt }] of this.remote) {
      if (this.now() - heardAt < silentInstanceMs) continue;
      this.replaceRemote(instance, []);
      this.remote.delete(instance);
    }
  }

  /** Sends what is left. Nothing may be called afterwards. */
  close(): void {
    this.flush();
    clearTimeout(this.timer);
  }

  private replace(connection: Id, presence: Presence): void {
    const person = this.people.get(connection);
    if (person === undefined) return;
    this.people.set(connection, { ...person, presence: this.withoutKeptBack(presence) });
    this.forHere.change(connection);
    this.forOthers.change(connection);
    this.schedule();
  }

  /** Changes what is known about a person without any news from them. */
  private correct(person: PresentPerson, presence: Presence): void {
    if (isSame(person.presence, presence)) return;
    const { connection } = person;
    this.people.set(connection, { ...person, presence });
    this.forHere.change(connection);
    if (this.local.has(connection)) this.forOthers.change(connection);
    this.schedule();
  }

  private withoutKeptBack(presence: Presence): Presence {
    const { selection, writing, moving } = presence;
    const isOpen = (object: Id): boolean => !this.outlets.isKeptBack(object);
    const moved = moving?.objects.filter(isOpen) ?? [];
    return {
      ...presence,
      selection: selection.filter(isOpen),
      writing: writing !== null && isOpen(writing) ? writing : null,
      moving: moving === null || moved.length === 0 ? null : { ...moving, objects: moved },
    };
  }

  private publishOwn(): void {
    this.outlets.publish({ type: 'people', instance: this.instance, people: this.own() });
  }

  private replaceRemote(instance: Id, people: readonly PresentPerson[]): void {
    const known = this.remoteConnections(instance);
    const present = new Set(people.map(({ connection }) => connection));
    for (const connection of [...known]) {
      if (!present.has(connection)) this.removeRemote(known, connection);
    }
    for (const person of people) this.putRemote(known, person);
  }

  private changeRemote(hint: Extract<BoardHint, { type: 'presence' }>): void {
    const known = this.remoteConnections(hint.instance);
    for (const person of hint.joined) this.putRemote(known, person);
    for (const { connection, presence } of hint.changed) {
      const person = known.has(connection) ? this.people.get(connection) : undefined;
      if (person !== undefined) this.putRemote(known, { ...person, presence });
    }
    for (const connection of hint.left) this.removeRemote(known, connection);
  }

  private remoteConnections(instance: Id): Set<Id> {
    const connections = this.remote.get(instance)?.connections ?? new Set();
    this.remote.set(instance, { heardAt: this.now(), connections });
    return connections;
  }

  private putRemote(known: Set<Id>, reported: PresentPerson): void {
    const presence = this.isQuiet
      ? quietly(reported.presence)
      : this.withoutKeptBack(reported.presence);
    const person = { ...reported, presence };
    const { connection } = person;
    const before = this.people.get(connection);
    known.add(connection);
    this.people.set(connection, person);
    if (before === undefined) this.forHere.join(connection);
    // A repeated report is no movement, otherwise resting pointers would never disappear.
    else if (isSame(before.presence, person.presence)) return;
    else this.forHere.change(connection);
    this.schedule();
  }

  private removeRemote(known: Set<Id>, connection: Id): void {
    if (!known.delete(connection)) return;
    this.people.delete(connection);
    this.forHere.leave(connection);
    this.schedule();
  }

  private schedule(): void {
    if (this.timer !== undefined) return;
    const waitMs = Math.max(0, this.sentAt + bundleMs - this.now());
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, waitMs);
  }

  private flush(): void {
    this.sentAt = this.now();
    const forOthers = this.forOthers.take(this.people);
    if (forOthers !== null) {
      this.outlets.publish({ type: 'presence', instance: this.instance, ...forOthers });
    }
    const forHere = this.forHere.take(this.people);
    if (forHere !== null) this.outlets.broadcast({ type: 'presence', ...forHere });
  }
}

/** What somebody may show who cannot change objects. Others would see them move all the same. */
export function withoutEditing(presence: Presence): Presence {
  return { ...presence, writing: null, moving: null };
}

/** What may be told while a board is quiet. */
function quietly({ handRaisedAt }: Presence): Presence {
  return { ...nothingShown, ...(handRaisedAt !== undefined && { handRaisedAt }) };
}

function isSame(a: Presence, b: Presence): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
