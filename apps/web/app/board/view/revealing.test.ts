import type { Id, Rect } from '@zukumi/model';
import { readingMs } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { dismissNotices, notices } from '~/notice/notices';
import { boardObject, calm, viewOf } from '../test-support';
import { roundRevealing } from './revealing';

type Surroundings = Parameters<typeof roundRevealing>[0];

const [note, sheet] = [boardObject('note'), boardObject('hidden_sheet')];
const inView: Rect = { x: -100, y: -100, width: 200, height: 200 };
const farAway: Rect = { x: 5_000, y: 5_000, width: 200, height: 200 };
const select = vi.fn<(ids: readonly Id[]) => void>();
const include = vi.fn<(ids: readonly Id[]) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  return () => {
    dismissNotices();
    vi.useRealTimers();
  };
});

function board(place: Rect, changes: Partial<Surroundings> = {}): Surroundings {
  return {
    desk: {
      engine: { bounds: () => place, select, camera: { include } },
      session: { view: viewOf(note, sheet) },
    },
    acting: { isActing: () => false },
    tellers: { text: (key) => key },
    state: { engineState: { value: calm } },
    elements: elementsWith({}),
    ...changes,
  };
}

const elementsWith = (host: object | null): Surroundings['elements'] => ({
  canvasSize: { value: { width: 1_000, height: 700 } },
  obstacles: { value: [] },
  host: { value: host },
});

it('WRK-06 AK5: with notes out of view should say nothing until everybody has had time to read', () => {
  roundRevealing(board(farAway))(new Set([note.id]));

  vi.advanceTimersByTime(readingMs - 1);

  expect(notices.value).toEqual([]);
  expect(include).not.toHaveBeenCalled();
});

it('WRK-06 AK5: with notes out of view should then offer the way and not move the view', () => {
  roundRevealing(board(farAway))(new Set([note.id]));

  vi.advanceTimersByTime(readingMs);

  expect(notices.value).toMatchObject([{ text: 'rounds.shown', action: { label: 'rounds.show' } }]);
  expect(include).not.toHaveBeenCalled();
});

it('WRK-06 AK5: with the offer taken should show the notes', () => {
  roundRevealing(board(farAway))(new Set([note.id]));
  vi.advanceTimersByTime(readingMs);

  notices.value[0]?.action?.run();

  expect(include).toHaveBeenCalledExactlyOnceWith([note.id]);
});

it.each([
  ['every note in view', board(inView), note.id],
  ['the board left meanwhile', board(farAway, { elements: elementsWith(null) }), note.id],
  ['nothing revealed', board(farAway), sheet.id],
])('WRK-06 AK5: with %s should say nothing', (_case, core, changed) => {
  roundRevealing(core)(new Set([changed]));

  vi.advanceTimersByTime(readingMs);

  expect(notices.value).toEqual([]);
});

it.each([
  ['nothing going on', false, 1],
  ['the person in the middle of something', true, 0],
])('WRK-06 AK5: with %s should know whether to clear the selection', (_case, isActing, times) => {
  roundRevealing(board(inView, { acting: { isActing: () => isActing } }))(new Set([note.id]));

  expect(select).toHaveBeenCalledTimes(times);
});
