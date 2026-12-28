import type { PresentPerson } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { PresentPeople } from './present-people';

const moving = { objects: ['note'], dx: 10, dy: 0 };
const still = { pointer: null, selection: [], writing: null, moving: null };
const jonas: PresentPerson = {
  connection: 'c1',
  account: 'a1',
  name: 'Jonas',
  color: 'copper',
  label: null,
  presence: { ...still, moving },
};
const changed = vi.fn<() => void>();
let people: PresentPeople;

beforeEach(() => {
  vi.useFakeTimers();
  changed.mockReset();
  people = new PresentPeople(changed);
  people.replace([jonas]);
  return () => {
    vi.useRealTimers();
  };
});

function endDrag(): void {
  const update = { connection: 'c1', presence: still };
  people.update({ type: 'presence', joined: [], changed: [update], left: [] });
}

it('with a finished drag should keep the shift until the entry arrives', () => {
  endDrag();
  expect(people.list[0]?.presence.moving).toEqual(moving);

  people.receive([
    {
      seq: 1,
      transaction: 't',
      operations: [{ op: 'set', object: 'note', props: { x: 10 }, previous: 0 }],
    },
  ]);

  expect(people.list[0]?.presence.moving).toBeNull();
});

it('with no entry after a second should drop the shift', () => {
  endDrag();

  vi.advanceTimersByTime(1000);

  expect(people.list[0]?.presence.moving).toBeNull();
  expect(changed).toHaveBeenCalledTimes(3);
});

it('with a person leaving should remove them', () => {
  people.update({ type: 'presence', joined: [], changed: [], left: ['c1'] });

  expect(people.list).toEqual([]);
});

it('with an entry about another object should keep the shift', () => {
  endDrag();

  people.receive([
    {
      seq: 1,
      transaction: 't',
      operations: [{ op: 'set', object: 'other', props: { x: 10 }, previous: 0 }],
    },
  ]);

  expect(people.list[0]?.presence.moving).toEqual(moving);
});

it('with everybody told anew after a gap should not keep a shift from before', () => {
  endDrag();

  people.replace([{ ...jonas, presence: still }]);

  expect(people.list[0]?.presence.moving).toBeNull();
});
