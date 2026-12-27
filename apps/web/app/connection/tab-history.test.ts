import { beforeEach, expect, it, vi } from 'vitest';
import { forgetTabData } from '../session/tab-data';
import { TabHistory } from './tab-history';

const [person, board] = ['mira', 'board'];
const key = `zukumi-history/${person}/${board}`;

let stored: Record<string, string>;
let page: EventTarget & { visibilityState: string };
/** Characters that fit into the storage. */
let room: number;
let history: TabHistory;

beforeEach(() => {
  vi.useFakeTimers();
  stored = {};
  room = Infinity;
  const methods = {
    getItem: (name: string) => stored[name] ?? null,
    setItem: vi.fn((name: string, value: string) => {
      if (value.length > room) throw new Error('No room');
      stored[name] = value;
    }),
    removeItem: (name: string) => Reflect.deleteProperty(stored, name),
  };
  const storage = new Proxy(stored, {
    get: (_target, name) => methods[name as keyof typeof methods],
  });
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('document', page);
  history = new TabHistory(person, board);
  return () => {
    history.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});

function hide(): void {
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
}

it('ZFL-13 AK4: with several changes in a row should store only the last state, once', () => {
  const serialize = vi.fn(() => 'steps');
  for (let change = 0; change < 5; change += 1) history.write(serialize);
  expect(serialize).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1_000);

  expect(serialize).toHaveBeenCalledOnce();
  expect(history.read()).toBe('steps');
});

it('ZFL-13 AK4: with a change just before the page goes away should have it after the reload', () => {
  history.write(() => 'steps');

  hide();

  expect(new TabHistory(person, board).read()).toBe('steps');
});

it('ZFL-13 AK4: with a change on a hidden page should store it at once', () => {
  hide();

  history.write(() => 'steps');

  expect(history.read()).toBe('steps');
});

it('WRK-05 AK3: with steps that must not stay should replace them at once and store nothing older afterwards', () => {
  stored[key] = 'old';
  history.write(() => 'older');

  history.writeNow(() => 'new');
  const atOnce = history.read();
  vi.advanceTimersByTime(1_000);

  expect([atOnce, history.read()]).toEqual(['new', 'new']);
});

it('ZFL-13 AK4: with the board closed should store what still waits, and nothing afterwards', () => {
  history.write(() => 'steps');

  history.close();
  history.write(() => 'later');
  vi.advanceTimersByTime(1_000);

  expect(history.read()).toBe('steps');
});

it('ZFL-13 AK4: with little room should ask for fewer operations until they fit, also from then on', () => {
  room = 6_000;
  const serialize = vi.fn((most: number) => 'x'.repeat(most));

  history.write(serialize);
  vi.advanceTimersByTime(1_000);
  history.write(serialize);
  vi.advanceTimersByTime(1_000);

  expect(serialize.mock.calls).toEqual([[20_000], [10_000], [5_000], [5_000]]);
  expect(history.read()).toHaveLength(5_000);
});

it('ZFL-13 AK4: with no room at all should keep no outdated steps and not try for ever', () => {
  stored[key] = 'old';
  room = 0;

  history.write(() => 'steps');
  vi.advanceTimersByTime(1_000);

  expect(history.read()).toBeUndefined();
});

it('ZUG-03 AK1: with the person signed out should not bring their steps back while the page goes away', () => {
  history.write(() => 'steps');

  forgetTabData(person);
  hide();
  history.write(() => 'later');
  history.close();

  expect(stored).toEqual({});
});

it('ZUG-03 AK1: with somebody else signed out should go on storing', () => {
  history.write(() => 'steps');

  forgetTabData('pia');
  hide();

  expect(history.read()).toBe('steps');
});
