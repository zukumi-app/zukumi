import {
  objectIdOf,
  type BoardClient,
  type DocumentView,
  type Entry,
  type Id,
  type Outcome,
  type PresentPerson,
  type ResultsMessage,
  type ServerMessage,
} from '@zukumi/model';
import type { HiddenWriting } from '../rounds/hidden-writing';
import { announce, isAnnouncement, type Announcement } from './announcements';
import type { LeftWork } from './left-work';
import type { OwnChanges } from './own-changes';
import type { PresentPeople } from './present-people';
import type { SafeKeeping } from './safe-keeping';
import type { SessionEvents } from './session-contract';
import type { SessionStatus } from './session-status';
import { picturesInView, refusedAlong, refusedPictures } from './waiting-pictures';

export interface ArrivingPorts {
  readonly person: Id;
  readonly client: BoardClient;
  readonly view: DocumentView;
  readonly events: SessionEvents;
  readonly status: SessionStatus;
  readonly people: PresentPeople;
  /** Throws before the connection, because nothing can arrive then. */
  readonly hiding: () => HiddenWriting;
  readonly isHidden: (note: Id) => boolean;
  readonly changes: Pick<OwnChanges, 'take' | 'submit' | 'send'>;
  readonly leftWork: Pick<LeftWork, 'setAsideRefused'>;
  readonly keeping: Pick<SafeKeeping, 'hiddenConfirmed' | 'forgetOnceSafe'>;
  readonly reload: () => void;
  readonly signedOut: () => void;
}

/** Signs of life, and reactions from the workshop, which nothing here shows. */
const ignored = ['alive', 'bye', 'reaction'] as const satisfies readonly ServerMessage['type'][];
type IgnoredMessage = Extract<ServerMessage, { type: (typeof ignored)[number] }>;
type BoardMessage = Exclude<ServerMessage, Announcement | IgnoredMessage>;

function isIgnored(message: ServerMessage): message is IgnoredMessage {
  return ignored.some((type) => type === message.type);
}

/** Refused changes whose notes go on hidden. */
function goingOnHidden(
  { settled }: Outcome,
  hasMoved: boolean,
  hiding: HiddenWriting,
): ReadonlySet<Id> {
  const isMoved = ({ result }: Outcome['settled'][number]): boolean =>
    hasMoved && result.status === 'rejected' && result.reason === 'locked_by_round';
  return new Set(
    settled
      // Later changes of the same note end together with the one that has made it.
      .filter(
        (each) =>
          isMoved(each) || each.transaction.operations.some(({ object }) => hiding.has(object)),
      )
      .map(({ transaction }) => transaction.id),
  );
}

/** Deals with everything the server says. */
export class ArrivingMessages {
  readonly #ports: ArrivingPorts;
  #ownConnection: Id | null = null;
  /** Transactions the server makes for this person. */
  readonly #expected = new Set<Id>();

  constructor(ports: ArrivingPorts) {
    this.#ports = ports;
  }

  expect(transaction: Id): void {
    this.#expected.add(transaction);
  }

  receive(message: ServerMessage): void {
    if (isIgnored(message)) return;
    if (isAnnouncement(message)) {
      announce(message, this.#ports.events, this.#ports.hiding);
      return;
    }
    this.#receiveChange(message);
  }

  #receiveChange(message: BoardMessage): void {
    const { client, status, people, changes } = this.#ports;
    switch (message.type) {
      case 'welcome':
        this.#welcome(message);
        break;
      case 'entries':
        people.receive(message.entries);
        this.#countOthers(message.entries);
        changes.take(client.receive(message));
        break;
      case 'catch_up':
        changes.take(client.receive(message));
        break;
      case 'results':
        this.#receiveResults(message);
        // Only now the next changes may go. After the greeting the state turns live by itself.
        changes.send();
        break;
      case 'hidden_results':
        this.#ports.hiding().receiveResults(message.results);
        break;
      case 'presence':
        people.update({ ...message, joined: this.#others(message.joined) });
        break;
      case 'access':
        status.update({ right: message.right });
        break;
      case 'reload':
        this.#ports.reload();
        break;
    }
  }

  #welcome(message: Extract<ServerMessage, { type: 'welcome' }>): void {
    const { person, status, events, people, signedOut } = this.#ports;
    this.#ownConnection = message.connection;
    // In another tab somebody else may have signed in, whom the server now takes this one for.
    if (message.people.some((each) => this.#isOwn(each) && each.account !== person)) {
      signedOut();
      return;
    }
    status.update({ right: message.right });
    events.workshopMessage({ type: 'connected', serverTime: message.serverTime });
    people.replace(this.#others(message.people));
  }

  /** What a round has refused goes on hidden instead of counting as lost. */
  #receiveResults(message: ResultsMessage): void {
    const { client, view, events, changes, keeping, leftWork } = this.#ports;
    const hiding = this.#ports.hiding();
    const aside = leftWork.setAsideRefused(client.pending, message.results, hiding.hidingRound);
    if (aside.size > 0) changes.take(client.withdraw(aside));
    if (hiding.waiting.length === 0) keeping.hiddenConfirmed();
    const { adopted, rest } = hiding.adoptRefused(message.results, client.pending);
    // Before the refused changes are taken back, because then their objects are gone.
    const { pending } = client;
    const pictures = picturesInView(pending, view);
    const outcome = client.receive(message);
    const missing = refusedPictures(outcome.rejected, pictures);
    const along = refusedAlong(pending, outcome.rejected, missing);
    const goesAgain = new Set(along.flatMap(({ texts }) => texts.map(({ object }) => object)));
    const isOpen = ({ object }: { readonly object?: Id }): boolean =>
      object === undefined || !hiding.has(object);
    const kept = outcome.keptTexts.filter((text) => isOpen(text) && !goesAgain.has(text.object));
    const lost = kept.filter(
      (text) => text.cause !== 'locked_by_round' || !hiding.continueText(text),
    );
    const moved = adopted + kept.length - lost.length;
    const goesOnHidden = goingOnHidden(outcome, moved > 0, hiding);
    const afterwards = {
      ...outcome,
      keptTexts: lost,
      overruled: outcome.overruled.filter(isOpen),
      rejected: outcome.rejected.filter(
        (result) =>
          isOpen(result) &&
          (moved === 0 || result.reason !== 'locked_by_round') &&
          !missing.some(({ object }) => object === result.object),
      ),
    };
    changes.take(afterwards, goesOnHidden);
    for (const { transaction, texts } of along) {
      const { operations, onlyIf, unnamedBy } = transaction;
      changes.submit(operations, texts, { onlyIf, unnamedBy });
    }
    for (const { isDeleted, ...picture } of missing) {
      if (!isDeleted) events.pictureMissing(picture);
    }
    if (moved > 0) events.hidden(moved);
    changes.submit(rest.operations, rest.texts);
    if (goesOnHidden.size > 0) keeping.forgetOnceSafe([...goesOnHidden]);
  }

  #countOthers(entries: readonly Entry[]): void {
    const { client, events, isHidden } = this.#ports;
    const own = new Set([
      ...client.pending.map(({ transaction }) => transaction.id),
      ...this.#expected,
    ]);
    const objects = entries
      // The end of a round says itself that all notes are there.
      .filter(({ transaction, shownAt }) => !own.has(transaction) && shownAt === undefined)
      .flatMap(({ operations }) => operations.map(objectIdOf))
      .filter((id) => !isHidden(id));
    if (objects.length > 0) events.othersChanged(new Set(objects).size);
  }

  /** The server tells everyone the same, also about the own connection. */
  #isOwn({ connection }: PresentPerson): boolean {
    return connection === this.#ownConnection;
  }

  #others(people: readonly PresentPerson[]): PresentPerson[] {
    return people.filter((person) => !this.#isOwn(person));
  }
}
