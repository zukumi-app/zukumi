import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { NotesAhead } from '../board/view/notes-ahead';
import { runIn } from '../board/test-support';
import type { RoundMoment } from './round-moment';
import { openRound } from './test-support';
import { useNotesAhead, type NotesAheadPorts } from './use-notes-ahead';

const round = openRound();
const own = { center: { x: 5, y: 6 }, zoom: 1 };
const ahead = {
  areOutOfView: vi.fn<NotesAhead['areOutOfView']>(),
  show: vi.fn<NotesAhead['show']>(),
  focusBoard: vi.fn<NotesAhead['focusBoard']>(),
};
const board = {
  view: vi.fn<NotesAheadPorts['board']['view']>(),
  show: vi.fn<NotesAheadPorts['board']['show']>(),
  isBusy: vi.fn<NotesAheadPorts['board']['isBusy']>(),
  isActing: vi.fn<NotesAheadPorts['board']['isActing']>(),
};

beforeEach(() => {
  vi.resetAllMocks();
  ahead.areOutOfView.mockReturnValue(true);
  board.view.mockReturnValue(own);
  board.isBusy.mockReturnValue(false);
  board.isActing.mockReturnValue(false);
});

const at = (count: number | null): RoundMoment => ({
  round,
  phase: count === null ? 'revealing' : 'countdown',
  isOverdue: false,
  count,
});

/** Counts down through these seconds. */
async function countThrough(
  counts: readonly (number | null)[],
  changes: Partial<NotesAheadPorts> = {},
) {
  const [first = null, ...rest] = counts;
  const moment = shallowRef(at(first));
  const used = runIn(effectScope(), () =>
    useNotesAhead({
      ...{ moment: () => moment.value, board, isLed: () => false },
      loadAhead: () => Promise.resolve(ahead),
      ...changes,
    }),
  );
  // Once for the part that loads, once for what follows from it.
  await nextTick();
  await nextTick();
  const goOn = async (count: number | null): Promise<void> => {
    moment.value = at(count);
    await nextTick();
  };
  for (const count of rest) await goOn(count);
  return { ...used, goOn };
}

it('WRK-06 AK5: with five and four left should offer to stay and move nobody', async () => {
  const { offer } = await countThrough([5, 4]);

  expect(offer.value).toBe('stay');
  expect(ahead.show).not.toHaveBeenCalled();
});

it('WRK-06 AK5: with three left should show the notes once and offer the way back', async () => {
  const { offer } = await countThrough([5, 4, 3, 3, 2, 1, null]);

  expect(ahead.show).toHaveBeenCalledExactlyOnceWith(round);
  expect(offer.value).toBe('back');
});

it('WRK-06 AK5: with the person staying should not move them', async () => {
  const { offer, keepOwnPlace, goOn } = await countThrough([5]);

  keepOwnPlace();
  for (const count of [4, 3, 2, 1, null]) await goOn(count);

  expect(ahead.show).not.toHaveBeenCalled();
  expect(board.show).not.toHaveBeenCalled();
  expect(offer.value).toBeNull();
});

it('WRK-06 AK5: with the person going back should show exactly their own place', async () => {
  const { offer, keepOwnPlace } = await countThrough([4, 3]);

  keepOwnPlace();

  expect(board.show).toHaveBeenCalledExactlyOnceWith(own);
  expect(offer.value).toBeNull();
});

it.each([
  [
    'an open field',
    () => {
      board.isBusy.mockReturnValue(true);
    },
  ],
  [
    'the view being moved by hand',
    () => {
      board.isActing.mockReturnValue(true);
    },
  ],
  [
    'no picture yet',
    () => {
      board.view.mockReturnValue(null);
    },
  ],
  [
    'every note in view',
    () => {
      ahead.areOutOfView.mockReturnValue(false);
    },
  ],
])('WRK-06 AK5: with %s should not move the view, also not later', async (_case, prepare) => {
  prepare();
  const { offer, goOn } = await countThrough([4, 3]);
  board.isBusy.mockReturnValue(false);
  board.isActing.mockReturnValue(false);
  ahead.areOutOfView.mockReturnValue(true);

  await goOn(2);

  expect(ahead.show).not.toHaveBeenCalled();
  expect(offer.value).toBeNull();
});

it('WRK-06 AK5: with somebody else leading the view should neither move nor offer anything', async () => {
  const { offer } = await countThrough([5, 4, 3], { isLed: () => true });

  expect(ahead.show).not.toHaveBeenCalled();
  expect(offer.value).toBeNull();
});

it.each([2, 1, null])(
  'WRK-06 AK5: with the board opened at %s should not move the view any more',
  async (count) => {
    const { offer } = await countThrough([count]);

    expect(ahead.show).not.toHaveBeenCalled();
    expect(offer.value).toBeNull();
  },
);

it('with the keyboard in the strip should hand it over to the board', async () => {
  const { focusBoard } = await countThrough([5]);

  focusBoard();

  expect(ahead.focusBoard).toHaveBeenCalledOnce();
});
