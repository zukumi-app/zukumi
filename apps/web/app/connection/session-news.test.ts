import { beforeEach, expect, it, vi } from 'vitest';
import type { OpenSocket } from './live-connection';
import { jonas, newId, openTab, pass, TestServer, type TestTab } from './test-support';

const by = { id: jonas.account, name: 'Jonas', color: 'copper', label: null };

const view = { center: { x: 1, y: 2 }, zoom: 1 };

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

/** A session whose server says what the test wants. */
async function openTold(): Promise<
  TestTab & { readonly sent: unknown[]; readonly say: (message: object) => void }
> {
  const sent: unknown[] = [];
  let say: (message: object) => void = () => undefined;
  const openSocket: OpenSocket = (events) => {
    say = (message) => {
      events.received(JSON.stringify(message));
    };
    return {
      send: (text) => {
        sent.push(JSON.parse(text));
      },
      close: () => undefined,
    };
  };
  const tab = await openTab(server, { ports: { openSocket } });
  return { ...tab, sent, say };
}

it.each([
  ['WRK-03 AK2', 'own_votes', 'own_votes_changed'],
  ['ZUS-11 AK2', 'reports', 'reports_changed'],
  ['NOT-08 AK2', 'reactions', 'reactions_changed'],
  ['ZUS-11', 'withheld', 'withheld_changed'],
])(
  '%s: with news about %s should pass it on and leave the board alone',
  async (...[, area, type]) => {
    const { events, say } = await openTold();

    say({ type: 'changed', area });

    expect(events.workshopMessage).toHaveBeenCalledExactlyOnceWith({ type });
    expect(events.boardChanged).not.toHaveBeenCalled();
  },
);

it('BRD-09 AK1: with the settings of the board changed by somebody should say so', async () => {
  const { events, say } = await openTold();

  say({ type: 'changed', area: 'board' });

  expect(events.boardChanged).toHaveBeenCalledOnce();
  expect(events.workshopMessage).not.toHaveBeenCalled();
});

it.each([
  ['WRK-07 AK3', 'votes given', { type: 'vote_progress', vote: newId(), done: 1, total: 3 }],
  [
    'WRK-05',
    'hidden notes written',
    { type: 'round_progress', round: newId(), notes: [], done: 1, total: 3 },
  ],
  ['ZUS-03', 'a call to a place', { type: 'summoned', by, view }],
  ['WRK-01 AK3', 'a wish to take over', { type: 'moderation_requested', by }],
])('%s: with %s should tell the workshop', async (...[, , message]) => {
  const { events, say } = await openTold();

  say(message);

  expect(events.workshopMessage).toHaveBeenCalledExactlyOnceWith(message);
});

it('ZUS-08: with something unread should tell the notifications', async () => {
  const { events, say } = await openTold();

  say({ type: 'notified', unread: 2 });

  expect(events.talkMessage).toHaveBeenCalledExactlyOnceWith({ type: 'notified', unread: 2 });
});

it('ZUS-03: with everybody called to a place should send where it is', async () => {
  const { session, sent, say } = await openTold();
  const stand = { epoch: server.board.document().epoch, seq: 0 };
  say({ type: 'catch_up', stand, objects: [], deleted: [] });

  session.summon(view);

  expect(sent.at(-1)).toEqual({ type: 'summon', view });
});

it('WRK-03 AK2: with a new connection should tell the time of the server', async () => {
  const { events } = await openTab(server);
  const anyText: unknown = expect.any(String);

  await pass();

  expect(events.workshopMessage).toHaveBeenCalledWith({
    type: 'connected',
    serverTime: anyText,
  });
});
