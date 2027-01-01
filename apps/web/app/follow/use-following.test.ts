import type { BoardView } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { useFollowing, type Followable } from './use-following';

const show = vi.fn<(view: BoardView) => void>();
const ownView = vi.fn<() => BoardView | null>();
const viewAt = (x: number): BoardView => ({ center: { x, y: 0 }, zoom: 1 });
const mira = (view: BoardView | null): Followable => ({
  connection: 'c1',
  name: 'Mira',
  label: null,
  view,
});

beforeEach(() => {
  vi.useFakeTimers();
  show.mockReset();
  ownView.mockReset().mockReturnValue(null);
  return () => {
    vi.useRealTimers();
  };
});

it('ZUS-03 AK1: with a person followed should show what they see at once', () => {
  const { follow } = useFollowing(shallowRef([mira(viewAt(10))]), { view: ownView, show });

  follow('c1');

  expect(show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it('ZUS-03 AK1: with the followed person moving on should move along', () => {
  const people = shallowRef([mira(viewAt(10))]);
  useFollowing(people, { view: ownView, show }).follow('c1');

  people.value = [mira(viewAt(20))];

  expect(show).toHaveBeenLastCalledWith(viewAt(20));
});

it('with only the pointer of the followed person moving should not touch the view', () => {
  const people = shallowRef([mira(viewAt(10))]);
  useFollowing(people, { view: ownView, show }).follow('c1');

  people.value = [mira(viewAt(10))];

  expect(show).toHaveBeenCalledOnce();
});

it('ZUS-03 AK1: with an own input should no longer move along', () => {
  const people = shallowRef([mira(viewAt(10))]);
  const { follow, stop } = useFollowing(people, { view: ownView, show });
  follow('c1');

  stop();
  people.value = [mira(viewAt(20))];

  expect(show).toHaveBeenCalledOnce();
});

it('with the followed person gone should end by itself', () => {
  const people = shallowRef([mira(viewAt(10))]);
  const { follow, followed } = useFollowing(people, { view: ownView, show });
  follow('c1');

  people.value = [];

  expect(followed.value).toBeNull();
});

it('ZUS-03 AK1: with two people following each other should not swap their views again and again', () => {
  ownView.mockReturnValue(viewAt(1));
  const people = shallowRef([mira(viewAt(10))]);
  useFollowing(people, { view: ownView, show }).follow('c1');

  people.value = [mira(viewAt(1))];

  expect(show).toHaveBeenCalledExactlyOnceWith(viewAt(10));
});

it('ZUS-03 AK1: with the followed person going later to where one was before should move along', () => {
  ownView.mockReturnValue(viewAt(1));
  const people = shallowRef([mira(viewAt(10))]);
  useFollowing(people, { view: ownView, show }).follow('c1');
  vi.advanceTimersByTime(3_000);

  people.value = [mira(viewAt(1))];

  expect(show).toHaveBeenLastCalledWith(viewAt(1));
});
