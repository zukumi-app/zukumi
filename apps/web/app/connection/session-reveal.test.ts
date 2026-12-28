import type { Id } from '@zukumi/model';
import { exampleObject } from '@zukumi/model/testing';
import { beforeEach, expect, it, vi } from 'vitest';
import { ServerClock } from '../workshop/server-clock';
import { newId, openTab, pass, TestServer } from './test-support';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

/** A change by the server itself that everybody sees a second later. */
function announceNote(shownIn: number): Id {
  const object = newId();
  const { id, kind, props, texts } = exampleObject('note', object);
  const shownAt = new Date(Date.now() + shownIn).toISOString();
  server.board.change(
    0,
    [
      {
        op: 'put',
        object: { id, kind, props, texts },
      },
    ],
    shownAt,
  );
  return object;
}

it('WRK-06 AK3: with a change announced for later should show it at that moment and not before', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const note = announceNote(1_000);

  await pass(999);
  const before = session.view.get(note);
  await pass(1);

  expect(before).toBeUndefined();
  expect(session.view.get(note)).toBeDefined();
  expect(events.changed).toHaveBeenLastCalledWith(new Set([note]));
});

it('WRK-06 AK5: with a reveal should know and tell which notes it has shown', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const earlier = [...session.revealed];
  const note = announceNote(1_000);

  await pass(1_000);

  expect(earlier).toEqual([]);
  expect([...session.revealed]).toEqual([note]);
  expect(events.revealed).toHaveBeenCalledExactlyOnceWith(new Set([note]));
});

it('WRK-06 AK3: with a wrong clock on this device should still show it at the moment of the server', async () => {
  const clock = new ServerClock();
  const { session } = await openTab(server, { ports: { clock } });
  await pass();
  const ahead = 3_600_000;
  clock.reset();
  clock.observe(new Date(Date.now() - ahead).toISOString(), Date.now());

  const note = announceNote(1_000 - ahead);
  await pass(999);
  const before = session.view.get(note);
  await pass(1);

  expect(before).toBeUndefined();
  expect(session.view.get(note)).toBeDefined();
});

it('WRK-06 AK3: with the board left before the moment of the reveal should show nothing any more', async () => {
  const { session, events } = await openTab(server);
  await pass();
  announceNote(1_000);
  await pass();

  session.stop();
  await pass(1_000);

  expect(events.revealed).not.toHaveBeenCalled();
});
