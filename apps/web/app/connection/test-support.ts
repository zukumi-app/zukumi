import {
  clientMessageSchema,
  type BoardDocument,
  type Id,
  type TransactionRule,
  type WritableProps,
} from '@zukumi/model';
import {
  createSimulation,
  type BoardSimulation,
  type SimulatedConnection,
  type SimulatedPerson,
} from '@zukumi/model/testing';
import { vi } from 'vitest';
import { BoardSession } from './board-session';
import type { SessionEvents, SessionPorts } from './session-contract';
import type { FinalReason, OpenSocket } from './live-connection';
import { ServerClock } from '../workshop/server-clock';
import { MemoryQueue } from './test-support/memory-queue';
import { MemoryHiddenNotes } from './test-support/memory-hidden-notes';

export { MemoryDatabase, stubBrowserStorage } from './memory-database';
export { MemoryHiddenNotes, MemoryQueue };

let nextId = 0;

export function newId(): Id {
  nextId += 1;
  return `00000000-0000-4000-8000-${nextId.toString(16).padStart(12, '0')}`;
}

export const mira: SimulatedPerson = {
  account: newId(),
  name: 'Mira',
  color: 'ocean',
  right: 'edit',
};
export const jonas: SimulatedPerson = {
  account: newId(),
  name: 'Jonas',
  color: 'copper',
  right: 'edit',
};

export function noteProps(change: Partial<WritableProps<'note'>> = {}): WritableProps<'note'> {
  return { x: 0, y: 0, order: 'V00000', format: 'normal', scale: 1, color: 'straw', ...change };
}

/** The simulated server behind a network with delay, which can also fail. */
export class TestServer {
  readonly board: BoardSimulation = createSimulation({
    now: () => Date.now(),
    newId,
    rules: () => this.rules,
  });
  /** What the server refuses besides missing rights. */
  rules: readonly TransactionRule[] = [];
  isReachable = true;
  /** Answers are lost, although the server has done its work. */
  losesAnswers = false;
  /** Milliseconds between two moments in which a new connection passes on what it has. */
  latency = 20;
  readonly #open = new Set<() => void>();

  socketFor(person: SimulatedPerson, instance: number): OpenSocket {
    return (events) => {
      let connection: SimulatedConnection | null = null;
      const close = () => {
        if (!this.#open.delete(close)) return;
        connection?.close();
        connection = null;
        events.closed();
      };
      // Handling a message may close the connection, so each step looks again.
      const take = () => connection?.deliverToBrowser() ?? null;
      const drain = () => {
        for (let next = take(); next !== null; next = take()) {
          if (!this.losesAnswers) events.received(JSON.stringify(next));
        }
      };
      this.#open.add(close);
      setTimeout(() => {
        if (!this.isReachable) {
          close();
          return;
        }
        connection = this.board.connect(instance, person);
        events.opened();
      }, this.latency);
      const pulse = setInterval(() => {
        if (!this.#open.has(close)) {
          clearInterval(pulse);
          return;
        }
        while (connection?.deliverToServer() === true);
        this.board.synchronise(0);
        this.board.synchronise(1);
        drain();
      }, this.latency);
      return {
        send: (text) => {
          connection?.send(clientMessageSchema.parse(JSON.parse(text)));
        },
        close,
      };
    };
  }

  loadDocument(): Promise<BoardDocument> {
    return this.isReachable
      ? Promise.resolve(this.board.document())
      : Promise.reject(new Error('unreachable'));
  }

  /** Cuts all connections. New ones fail until the network is back. */
  disconnect(): void {
    this.isReachable = false;
    for (const close of [...this.#open]) close();
  }
}

export interface TestTab {
  readonly session: BoardSession;
  readonly events: { [Name in keyof SessionEvents]: ReturnType<typeof vi.fn<SessionEvents[Name]>> };
  readonly queue: MemoryQueue;
  readonly hiddenNotes: MemoryHiddenNotes;
}

interface TabOptions {
  readonly person?: SimulatedPerson;
  readonly instance?: number;
  readonly queue?: MemoryQueue;
  readonly hiddenNotes?: MemoryHiddenNotes;
  readonly refusal?: FinalReason;
  readonly ports?: Partial<SessionPorts>;
  /** Listens in addition to the recorded events. */
  readonly events?: SessionEvents;
}

export async function openTab(server: TestServer, options: TabOptions = {}): Promise<TestTab> {
  const tab = await startTab(server, options);
  await vi.dynamicImportSettled();
  return tab;
}

/** Records every event and passes it on to whoever listens as well. */
function recordEvents(also: Partial<SessionEvents> = {}): TestTab['events'] {
  return {
    loaded: vi.fn<SessionEvents['loaded']>(also.loaded),
    changed: vi.fn<SessionEvents['changed']>(also.changed),
    stepped: vi.fn<SessionEvents['stepped']>(also.stepped),
    stateChanged: vi.fn<SessionEvents['stateChanged']>(also.stateChanged),
    othersChanged: vi.fn<SessionEvents['othersChanged']>(also.othersChanged),
    boardChanged: vi.fn<SessionEvents['boardChanged']>(also.boardChanged),
    workshopMessage: vi.fn<SessionEvents['workshopMessage']>(also.workshopMessage),
    talkMessage: vi.fn<SessionEvents['talkMessage']>(also.talkMessage),
    rejected: vi.fn<SessionEvents['rejected']>(also.rejected),
    pictureMissing: vi.fn<SessionEvents['pictureMissing']>(also.pictureMissing),
    hidden: vi.fn<SessionEvents['hidden']>(also.hidden),
    addedOpenly: vi.fn<SessionEvents['addedOpenly']>(also.addedOpenly),
    placed: vi.fn<SessionEvents['placed']>(also.placed),
    revealed: vi.fn<SessionEvents['revealed']>(also.revealed),
    unnamed: vi.fn<SessionEvents['unnamed']>(also.unnamed),
    storageFailed: vi.fn<SessionEvents['storageFailed']>(also.storageFailed),
  };
}

/** A history as the storage of a tab keeps it, but only for this session. */
function memoryHistory(): SessionPorts['historyStore'] {
  let history: string | undefined;
  return {
    read: () => history,
    write: (serialize) => {
      history = serialize(Infinity);
    },
    writeNow: (serialize) => {
      history = serialize(Infinity);
    },
    close: () => undefined,
  };
}

/** As soon as the board is there, while code for later is still loading. */
export async function startTab(server: TestServer, options: TabOptions = {}): Promise<TestTab> {
  const { person = mira, instance = 0, queue = new MemoryQueue(), refusal = null, ports } = options;
  const { hiddenNotes = new MemoryHiddenNotes() } = options;
  const events = recordEvents(options.events);
  const session = new BoardSession(
    {
      person: person.account,
      storage: queue,
      hiddenStorage: hiddenNotes,
      openSocket: server.socketFor(person, instance),
      loadDocument: () => server.loadDocument(),
      loadHiding: () => import('../rounds/hidden-writing'),
      askAgain: () => Promise.reject(new Error('Nobody expects a missing part')),
      explainRefusal: () => Promise.resolve(refusal),
      historyStore: memoryHistory(),
      clock: new ServerClock(),
      newId,
      random: () => 1,
      ...ports,
    },
    events,
    person.right,
  );
  await session.start();
  return { session, events, queue, hiddenNotes };
}

/** Lets the network, the storage and all timers work for a while. */
export function pass(milliseconds = 200): Promise<unknown> {
  return vi.advanceTimersByTimeAsync(milliseconds);
}
