import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDocument } from '../api/board-content';
import { ApiError } from '../api/request';
import { loadBoard, loadMe } from '../api/routes';
import type { SessionEvents } from './session-contract';
import { openBrowserQueue } from './browser-queue';
import { openBoard } from './open-board';
import { boardObject } from '../board/test-support';
import { loadEngineParts } from '../board/engine-parts';
import { MemoryQueue, newId, noteProps } from './test-support';
import { meOf, personOf } from '../session/test-support';

vi.mock(import('../api/board-content'));
vi.mock(import('../api/routes'));
vi.mock(import('../board/engine-parts'));
vi.mock(import('./browser-queue'));

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static last: FakeSocket;
  readyState = 0;
  readonly send = vi.fn<(text: string) => void>();
  readonly close = vi.fn<() => void>();
  readonly address: string;

  constructor(address: URL) {
    super();
    this.address = address.href;
    FakeSocket.last = this;
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  drop(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

const board = newId();
const person = newId();
const epoch = newId();
let events: { [Name in keyof SessionEvents]: ReturnType<typeof vi.fn<SessionEvents[Name]>> };
let stored: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  stored = new Map();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('location', { href: 'https://board.example/boards/1' });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  vi.mocked(openBrowserQueue).mockResolvedValue(new MemoryQueue());
  vi.mocked(loadDocument).mockResolvedValue({ epoch, seq: 0, objects: [] });
  vi.mocked(loadEngineParts).mockResolvedValue();
  events = {
    loaded: vi.fn(),
    changed: vi.fn(),
    stepped: vi.fn(),
    stateChanged: vi.fn(),
    othersChanged: vi.fn(),
    boardChanged: vi.fn(),
    rejected: vi.fn(),
    pictureMissing: vi.fn(),
    workshopMessage: vi.fn(),
    talkMessage: vi.fn(),
    hidden: vi.fn(),
    addedOpenly: vi.fn(),
    placed: vi.fn(),
    revealed: vi.fn(),
    unnamed: vi.fn(),
    storageFailed: vi.fn(),
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Resolves with the connection on its way, which begins a moment after the board is there. */
async function open() {
  const session = await openBoard(
    {
      ...{ board, person, right: 'edit', clock: { at: (local) => local } },
      askAgain: () => Promise.resolve(),
    },
    events,
  );
  await vi.dynamicImportSettled();
  return session;
}

it('with a board opened should connect to its own address, encrypted like the page', async () => {
  const session = await open();

  expect(FakeSocket.last.address).toBe(`wss://board.example/api/boards/${board}/live`);
  expect(events.loaded).toHaveBeenCalledTimes(1);
  session.stop();
});

it('ZFL-15 AK4: with no storage in the browser should open the board and say so', async () => {
  vi.mocked(openBrowserQueue).mockRejectedValue(new Error('denied'));

  const session = await open();

  expect(events.storageFailed).toHaveBeenCalledTimes(1);
  expect(events.loaded).toHaveBeenCalledTimes(1);
  expect(stored.size).toBe(0);
  session.stop();
});

it('with a board that cannot be loaded should pass the failure on and close', async () => {
  vi.mocked(loadDocument).mockRejectedValue(new ApiError('not_found'));

  await expect(open()).rejects.toMatchObject({ code: 'not_found' });
});

describe('what the engine only needs for some objects', () => {
  it('Q-08: with a kanban board should be waited for, so that the first picture is complete', async () => {
    const parts = Promise.withResolvers<undefined>();
    vi.mocked(loadEngineParts).mockReturnValue(parts.promise);
    const objects = [boardObject('kanban')];
    vi.mocked(loadDocument).mockResolvedValue({ epoch, seq: 0, objects });

    const opening = open();
    await vi.dynamicImportSettled();
    const wasShownBefore = events.loaded.mock.calls.length > 0;
    parts.resolve(undefined);
    const session = await opening;

    expect(wasShownBefore).toBe(false);
    expect(events.loaded).toHaveBeenCalledTimes(1);
    session.stop();
  });

  it('Q-08: with a note somebody takes care of should wait for their figure', async () => {
    const parts = Promise.withResolvers<undefined>();
    vi.mocked(loadEngineParts).mockReturnValue(parts.promise);
    const objects = [boardObject('note', { assignee: person })];
    vi.mocked(loadDocument).mockResolvedValue({ epoch, seq: 0, objects });

    const opening = open();
    await vi.dynamicImportSettled();
    const wasShownBefore = events.loaded.mock.calls.length > 0;
    parts.resolve(undefined);
    const session = await opening;

    expect(wasShownBefore).toBe(false);
    session.stop();
  });

  it('Q-08: with ordinary objects should not hold the board up', async () => {
    vi.mocked(loadEngineParts).mockReturnValue(Promise.withResolvers<never>().promise);
    const objects = [boardObject('note')];
    vi.mocked(loadDocument).mockResolvedValue({ epoch, seq: 0, objects });

    const session = await open();

    expect(events.loaded).toHaveBeenCalledTimes(1);
    session.stop();
  });
});

describe('what the engine only needs for some objects', () => {
  it('Q-08: with the document still on its way should already be loading', async () => {
    vi.mocked(loadDocument).mockReturnValue(Promise.withResolvers<never>().promise);

    void open();

    await vi.waitFor(() => {
      expect(loadEngineParts).toHaveBeenCalledTimes(1);
    });
  });

  it('Q-08: with a failure should open the board without these objects', async () => {
    vi.mocked(loadEngineParts).mockRejectedValue(new Error('offline'));
    const objects = [boardObject('kanban')];
    vi.mocked(loadDocument).mockResolvedValue({ epoch, seq: 0, objects });

    const session = await open();

    expect(events.loaded).toHaveBeenCalledTimes(1);
    session.stop();
  });
});

it('with the socket not open yet should not send anything', async () => {
  const session = await open();

  session.showPresence({ pointer: { x: 1, y: 1 } });
  await vi.advanceTimersByTimeAsync(100);

  expect(FakeSocket.last.send).not.toHaveBeenCalled();
  session.stop();
});

it('with the socket open should say hello', async () => {
  const session = await open();

  FakeSocket.last.open();

  expect(JSON.parse(FakeSocket.last.send.mock.lastCall?.[0] ?? '{}')).toMatchObject({
    type: 'hello',
    stand: { epoch, seq: 0 },
  });
  session.stop();
});

const me = (id: string) => meOf({ person: personOf({ id }) });

it.each([
  [
    'the board gone',
    () => vi.mocked(loadBoard).mockRejectedValue(new ApiError('not_found')),
    'no_access',
  ],
  [
    'the hour of the administration over',
    () => vi.mocked(loadBoard).mockRejectedValue(new ApiError('reason_needed')),
    'no_access',
  ],
  [
    'the session over',
    () => vi.mocked(loadMe).mockRejectedValue(new ApiError('signed_out')),
    'signed_out',
  ],
  ['someone else signed in', () => vi.mocked(loadMe).mockResolvedValue(me(newId())), 'signed_out'],
])(
  'ZUG-10 AK3: with the connection refused and %s should end for that reason',
  async (...given) => {
    const [, arrange, reason] = given;
    vi.mocked(loadMe).mockResolvedValue(me(person));
    arrange();
    const session = await open();

    FakeSocket.last.drop();
    await vi.advanceTimersByTimeAsync(0);

    expect(session.state.connection).toEqual({ type: 'ended', reason });
    session.stop();
  },
);

it('ZUS-04 AK3: with only the network gone should try again', async () => {
  vi.mocked(loadMe).mockRejectedValue(new ApiError('offline'));
  const session = await open();
  const first = FakeSocket.last;

  first.drop();
  await vi.advanceTimersByTimeAsync(1_000);

  expect(session.state.connection.type).not.toBe('ended');
  expect(FakeSocket.last).not.toBe(first);
  session.stop();
});

it('ZUS-04 AK3: with the board still open to the person should take a refusal for a lost network', async () => {
  vi.mocked(loadMe).mockResolvedValue(me(person));
  const session = await open();
  const first = FakeSocket.last;

  first.drop();
  await vi.advanceTimersByTimeAsync(1_000);

  expect(loadBoard).toHaveBeenCalledExactlyOnceWith(board);
  expect(session.state.connection.type).not.toBe('ended');
  expect(FakeSocket.last).not.toBe(first);
  session.stop();
});

/** The server brings the board up to date, after which it is live. */
function greet(): void {
  FakeSocket.last.open();
  const caughtUp = { type: 'catch_up', stand: { epoch, seq: 0 }, objects: [], deleted: [] };
  FakeSocket.last.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(caughtUp) }));
}

it('with a message that is no text should ignore it', async () => {
  const session = await open();
  greet();

  FakeSocket.last.dispatchEvent(new MessageEvent('message', { data: new ArrayBuffer(1) }));

  expect(session.state.connection.type).toBe('live');
  session.stop();
});

it('ZUS-04 AK1: with a socket about to close should not send into the void but keep the change', async () => {
  const session = await open();
  greet();
  FakeSocket.last.send.mockClear();
  FakeSocket.last.readyState = 2;

  session.perform({
    operations: [{ op: 'create', object: newId(), kind: 'note', props: noteProps() }],
  });

  expect(FakeSocket.last.send).not.toHaveBeenCalled();
  expect(session.state.waitingObjects).toBe(1);
  session.stop();
});

it('ZFL-15 AK4: with no storage in the browser should still send every change', async () => {
  vi.mocked(openBrowserQueue).mockRejectedValue(new Error('denied'));
  const session = await open();
  greet();
  const object = newId();

  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });

  const sent = JSON.parse(FakeSocket.last.send.mock.lastCall?.[0] ?? '{}') as unknown;
  expect(sent).toMatchObject({
    type: 'transactions',
    transactions: [{ operations: [{ object }] }],
  });
  expect(events.storageFailed).toHaveBeenCalledTimes(1);
  session.stop();
});

it('ZFL-15 AK4: with the storage of the tab full should still send every change and keep no outdated steps', async () => {
  stored.set(`zukumi-history/${person}/${board}`, '[]');
  const session = await open();
  greet();
  const [first, second] = [newId(), newId()];
  vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

  for (const object of [first, second]) {
    session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  }

  const sent = FakeSocket.last.send.mock.calls.map(([text]) => text).join(' ');
  expect(sent).toContain(first);
  expect(session.state.waitingObjects).toBe(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(stored.size).toBe(0);
  session.stop();
});

it('BRD-05: with a storage that takes long to open should already ask for the document', async () => {
  const opening = Promise.withResolvers<MemoryQueue>();
  vi.mocked(openBrowserQueue).mockReturnValue(opening.promise);

  const opened = open();
  await vi.advanceTimersByTimeAsync(0);
  const asked = vi.mocked(loadDocument).mock.calls.length;
  opening.resolve(new MemoryQueue());
  (await opened).stop();

  expect(asked).toBe(1);
  expect(loadDocument).toHaveBeenCalledOnce();
});
