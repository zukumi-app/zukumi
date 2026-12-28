import type { BoardView, Summons } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { useCall, type CallPorts } from './use-call';

const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const viewAt = (x: number): BoardView => ({ center: { x, y: 0 }, zoom: 1.5 });
const callTo = (x: number): Summons => ({ by: mira, view: viewAt(x) });

let shown: BoardView;
const isActing = vi.fn<CallPorts['isActing']>();
const called = vi.fn<CallPorts['called']>();
const moved = vi.fn<CallPorts['moved']>();
const show = vi.fn<CallPorts['show']>((view) => {
  shown = view;
});

beforeEach(() => {
  vi.clearAllMocks();
  isActing.mockReturnValue(false);
  shown = viewAt(0);
});

const open = (own = 'jonas') =>
  useCall({ own: () => own, view: () => shown, show, isActing, called, moved });

it('ZUS-03 AK2: with a call to the group should be there at once', () => {
  open().receive(callTo(100));

  expect(shown).toEqual(viewAt(100));
  expect(moved).toHaveBeenCalledExactlyOnceWith(mira, expect.any(Function));
});

it('ZUS-03 AK2: with the way back taken should show exactly what was there before', () => {
  open().receive(callTo(100));

  moved.mock.lastCall?.[1]();

  expect(shown).toEqual(viewAt(0));
});

it('ZUS-03 AK2: with a second call should lead back to where the first one began', () => {
  const { receive } = open();
  receive(callTo(100));
  receive(callTo(200));

  moved.mock.lastCall?.[1]();

  expect(shown).toEqual(viewAt(0));
});

it('ZUS-03 AK2: with the view moved in between should lead back to that', () => {
  const { receive } = open();
  receive(callTo(100));
  shown = viewAt(50);
  receive(callTo(200));

  moved.mock.lastCall?.[1]();

  expect(shown).toEqual(viewAt(50));
});

it('ZUS-03 AK2: with the person typing should not move but keep the way open', () => {
  isActing.mockReturnValue(true);
  const { receive, missed, join } = open();
  receive(callTo(100));
  expect([shown, missed.value]).toEqual([viewAt(0), mira]);

  join();

  expect([shown, missed.value]).toEqual([viewAt(100), null]);
  expect(moved).not.toHaveBeenCalled();
});

it('ZUS-03 AK2: with "stay here" chosen should no longer offer the way', () => {
  isActing.mockReturnValue(true);
  const { receive, missed, stay } = open();
  receive(callTo(100));

  stay();

  expect([shown, missed.value]).toEqual([viewAt(0), null]);
});

it('ZUS-03 AK2: with the own call should stay and say that it has worked', () => {
  open('mira').receive(callTo(100));

  expect(show).not.toHaveBeenCalled();
  expect(called).toHaveBeenCalledOnce();
});
