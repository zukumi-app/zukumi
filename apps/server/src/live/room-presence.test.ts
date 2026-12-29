import { randomUUID } from 'node:crypto';
import type { Id, Presence, PresentPerson, ServerMessage } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BoardHint } from '../bus/hints.ts';
import { RoomPresence } from './room-presence.ts';

const otherInstance = randomUUID();
let sent: ServerMessage[];
let published: BoardHint[];
let presence: RoomPresence;
let keptBack: Set<Id>;

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  published = [];
  keptBack = new Set();
  presence = new RoomPresence(randomUUID(), {
    broadcast: (message) => {
      sent.push(message);
    },
    publish: (hint) => {
      published.push(hint);
    },
    isKeptBack: (object) => keptBack.has(object),
  });
});

afterEach(() => {
  presence.close();
  vi.useRealTimers();
});

function person(connection: Id = randomUUID()): PresentPerson {
  return {
    connection,
    account: randomUUID(),
    name: 'Aylin Torun',
    color: 'violet',
    label: null,
    presence: at(null),
  };
}

function at(x: number | null): Presence {
  return {
    pointer: x === null ? null : { x, y: 0 },
    selection: [],
    writing: null,
    moving: null,
  };
}

/** Lets a bundle go out, so that a test starts with nothing on the way. */
function settle(): void {
  vi.advanceTimersByTime(100);
  sent = [];
  published = [];
}

it('ZUS-02 AK1: with many movements in a moment should send only the last one', () => {
  const aylin = person();
  presence.join(aylin);
  settle();
  presence.change(aylin.connection, at(1));
  presence.change(aylin.connection, at(2));
  presence.change(aylin.connection, at(3));

  vi.advanceTimersByTime(50);

  expect(sent).toEqual([
    {
      type: 'presence',
      joined: [],
      changed: [{ connection: aylin.connection, presence: at(3) }],
      left: [],
    },
  ]);
});

it('ZUS-02 AK1: with constant movement should send at most one bundle every 50 ms', () => {
  const aylin = person();
  presence.join(aylin);
  settle();

  for (let time = 0; time < 1000; time += 10) {
    presence.change(aylin.connection, at(time));
    vi.advanceTimersByTime(10);
  }

  expect(sent.length).toBeGreaterThanOrEqual(19);
  expect(sent.length).toBeLessThanOrEqual(21);
});

it('with a movement after a pause should send it without waiting', () => {
  const aylin = person();
  presence.join(aylin);
  settle();
  presence.change(aylin.connection, at(1));

  vi.advanceTimersByTime(1);

  expect(sent).toHaveLength(1);
});

it('with someone who comes and moves at once should announce them where they are now', () => {
  const aylin = person();
  presence.join(aylin);
  presence.change(aylin.connection, at(7));

  vi.advanceTimersByTime(50);

  expect(sent).toEqual([
    { type: 'presence', joined: [{ ...aylin, presence: at(7) }], changed: [], left: [] },
  ]);
});

it('with someone on another instance should pass them on but not send them back', () => {
  const jonas = person();
  settle();

  presence.receive({
    type: 'presence',
    instance: otherInstance,
    joined: [jonas],
    changed: [],
    left: [],
  });
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([{ type: 'presence', joined: [jonas], changed: [], left: [] }]);
  expect(published).toEqual([]);
  expect(presence.everyone()).toEqual([jonas]);
  expect(presence.own()).toEqual([]);
});

it('with a repeated report without changes should stay silent', () => {
  const jonas = person();
  const report: BoardHint = { type: 'people', instance: otherInstance, people: [jonas] };
  presence.receive(report);
  settle();

  presence.receive(report);
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([]);
});

it('with a report that lacks someone should say that they have left', () => {
  const [jonas, mira] = [person(), person()];
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas, mira] });
  settle();

  presence.receive({ type: 'people', instance: otherInstance, people: [mira] });
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([{ type: 'presence', joined: [], changed: [], left: [jonas.connection] }]);
});

it('with an instance silent for ten seconds should remove its people', () => {
  const jonas = person();
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas] });
  settle();
  vi.advanceTimersByTime(10_000);

  presence.beat();
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([{ type: 'presence', joined: [], changed: [], left: [jonas.connection] }]);
});

it('with the question who is there should answer with the own people only', () => {
  const [aylin, jonas] = [person(), person()];
  presence.join(aylin);
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas] });
  settle();

  presence.receive({ type: 'who' });

  expect(published).toMatchObject([{ type: 'people', people: [aylin] }]);
});

it('with a movement of someone unknown should ignore it', () => {
  settle();

  presence.receive({
    type: 'presence',
    instance: otherInstance,
    joined: [],
    changed: [{ connection: randomUUID(), presence: at(1) }],
    left: [],
  });
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([]);
});

it('with the last person leaving should still tell the other instances', () => {
  const aylin = person();
  presence.join(aylin);
  settle();
  presence.leave(aylin.connection);

  presence.close();

  expect(published).toMatchObject([{ type: 'presence', left: [aylin.connection] }]);
});

it('WRK-04 AK5: with the board becoming quiet should take back what was shown', () => {
  const [aylin, jonas] = [person(), person()];
  presence.join(aylin);
  presence.join(jonas);
  presence.change(aylin.connection, at(1));
  settle();

  presence.setQuiet(true);
  vi.advanceTimersByTime(50);

  const changed = [{ connection: aylin.connection, presence: at(null) }];
  expect(sent).toEqual([{ type: 'presence', joined: [], changed, left: [] }]);
  expect(published).toMatchObject([{ type: 'presence', joined: [], changed, left: [] }]);
});

it('WRK-04 AK5: with a movement while quiet should tell nobody that something has happened', () => {
  const aylin = person();
  presence.join(aylin);
  presence.setQuiet(true);
  settle();

  presence.change(aylin.connection, at(1));
  presence.beat();
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([]);
  expect(published).toMatchObject([{ type: 'people', people: [aylin] }]);
});

it('WRK-04 AK5: with somebody coming while quiet should announce them', () => {
  const aylin = person();
  presence.setQuiet(true);

  presence.join(aylin);
  vi.advanceTimersByTime(50);

  expect(sent).toEqual([{ type: 'presence', joined: [aylin], changed: [], left: [] }]);
});

it('WRK-04 AK5: with somebody elsewhere still moving should show nothing of it while quiet', () => {
  const jonas = { ...person(), presence: at(1) };
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas] });
  settle();

  presence.setQuiet(true);
  presence.receive({
    type: 'presence',
    instance: otherInstance,
    joined: [],
    changed: [{ connection: jonas.connection, presence: at(2) }],
    left: [],
  });
  vi.advanceTimersByTime(50);

  const changed = [{ connection: jonas.connection, presence: at(null) }];
  expect(sent).toEqual([{ type: 'presence', joined: [], changed, left: [] }]);
  expect(presence.everyone()).toEqual([{ ...jonas, presence: at(null) }]);
});

it('ZUG-11 AK1: with somebody here who may no longer edit should drop only what changes objects', () => {
  const aylin = person();
  const object = randomUUID();
  const shown = { ...at(1), selection: [object] };
  presence.join(aylin);
  presence.change(aylin.connection, {
    ...shown,
    writing: object,
    moving: { objects: [object], dx: 900, dy: 0 },
  });
  settle();

  presence.stopEditing(aylin.connection);
  vi.advanceTimersByTime(50);

  const changed = [{ connection: aylin.connection, presence: shown }];
  expect(sent).toEqual([{ type: 'presence', joined: [], changed, left: [] }]);
  expect(published).toMatchObject([{ type: 'presence', changed }]);
});

it('ZUS-12 AK4: with laser pointers in use here and elsewhere should drop them while quiet', () => {
  const [aylin, jonas] = [person(), { ...person(), presence: { ...at(1), laser: true as const } }];
  presence.join(aylin);
  presence.change(aylin.connection, { ...at(1), laser: true });
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas] });
  settle();

  presence.setQuiet(true);
  vi.advanceTimersByTime(50);
  const [last] = sent.splice(0);
  presence.change(aylin.connection, { ...at(2), laser: true });
  presence.receive({ type: 'people', instance: otherInstance, people: [jonas] });
  vi.advanceTimersByTime(50);

  expect(last).toMatchObject({ changed: [{ presence: at(null) }, { presence: at(null) }] });
  expect(JSON.stringify([last, published, presence.everyone()])).not.toContain('laser');
  expect(sent).toEqual([]);
});

it('ZUS-09 AK3: with hands raised before and while quiet should show both and nothing else', () => {
  const [aylin, jonas] = [person(), person()];
  presence.join(aylin);
  presence.join(jonas);
  presence.change(aylin.connection, at(1));
  presence.changeHand(aylin.connection, '2026-12-24T10:00:00.000Z');
  settle();

  presence.setQuiet(true);
  presence.changeHand(jonas.connection, '2026-12-24T10:01:00.000Z');
  vi.advanceTimersByTime(50);

  expect(presence.everyone().map((each) => each.presence)).toEqual([
    { ...at(null), handRaisedAt: '2026-12-24T10:00:00.000Z' },
    { ...at(null), handRaisedAt: '2026-12-24T10:01:00.000Z' },
  ]);
});

it('ZUS-03 AK3: with somebody resting elsewhere should know where they are once the quiet is over', () => {
  const mira = person();
  const elsewhere = new RoomPresence(otherInstance, {
    broadcast: () => undefined,
    publish: (hint) => {
      presence.receive(hint);
    },
    isKeptBack: () => false,
  });
  elsewhere.join(mira);
  elsewhere.change(mira.connection, at(1));
  presence.setQuiet(true);
  elsewhere.receive({ type: 'who' });
  settle();

  presence.setQuiet(false);
  for (const hint of published) elsewhere.receive(hint);

  expect(presence.everyone()).toEqual([{ ...mira, presence: at(1) }]);
  elsewhere.close();
});

it('WRK-04 AK14: with somebody working on objects kept back should tell only about the others', () => {
  const aylin = person();
  const [open, hidden] = [randomUUID(), randomUUID()];
  keptBack.add(hidden);
  presence.join(aylin);
  settle();

  presence.change(aylin.connection, {
    ...{ pointer: null, selection: [open, hidden], writing: hidden },
    moving: { objects: [hidden], dx: 1, dy: 1 },
  });
  vi.advanceTimersByTime(50);

  const shown = { ...at(null), selection: [open] };
  expect(sent).toMatchObject([{ changed: [{ connection: aylin.connection, presence: shown }] }]);
  expect(JSON.stringify(published)).not.toContain(hidden);
});

it('with no quiet to end should not ask the others', () => {
  presence.setQuiet(false);

  expect(published).toEqual([]);
});

it('with the quiet over should show the next movement', () => {
  const aylin = person();
  presence.join(aylin);
  presence.setQuiet(true);
  presence.setQuiet(false);
  settle();

  presence.change(aylin.connection, at(1));
  vi.advanceTimersByTime(50);

  expect(sent).toMatchObject([{ changed: [{ presence: at(1) }] }]);
});
