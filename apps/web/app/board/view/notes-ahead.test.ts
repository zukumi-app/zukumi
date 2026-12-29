import type { Id, Rect } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { openRound } from '~/rounds/test-support';
import { boardObject, calm, viewOf } from '../test-support';
import { isPlainlySeen, notesAhead } from './notes-ahead';

type Surroundings = Parameters<typeof notesAhead>[0];

const middle: Rect = { x: -100, y: -100, width: 200, height: 200 };
const farAway: Rect = { x: 5_000, y: 5_000, width: 200, height: 200 };
/** Right below where the strip says how to go on. */
const nearTop: Rect = { x: -100, y: -330, width: 200, height: 200 };
const [sheet, ownNote, openNote] = [
  boardObject('hidden_sheet'),
  boardObject('note'),
  boardObject('note'),
];
const camera = {
  include: vi.fn<(ids: readonly Id[], above?: number) => void>(),
  glideTo: vi.fn<(view: unknown) => void>(),
};
const focus = vi.fn<() => void>();
const select = vi.fn<(ids: readonly Id[]) => void>();
let places: Map<Id, Rect>;

beforeEach(() => {
  vi.resetAllMocks();
  places = new Map([
    [sheet.id, middle],
    [ownNote.id, middle],
    [openNote.id, farAway],
  ]);
});

function board(changes: Partial<Surroundings> = {}): Surroundings {
  return {
    desk: {
      engine: { bounds: (id) => places.get(id) ?? null, camera, focus, select },
      session: { view: viewOf(sheet, ownNote, openNote), isHidden: (id) => id === ownNote.id },
    },
    state: { engineState: { value: calm } },
    elements: {
      canvasSize: shallowRef({ x: 0, y: 0, width: 1_000, height: 700 }),
      obstacles: shallowRef<readonly Rect[]>([]),
    },
    ...changes,
  };
}

const frame = { type: 'frame', frame: 'frame', rect: farAway } as const;

it('WRK-06 AK5: with sheets and own notes in view should leave open notes out of account', () => {
  expect(notesAhead(board()).areOutOfView(openRound())).toBe(false);
});

it.each([
  ['a sheet', sheet.id, farAway],
  ['an own hidden note', ownNote.id, farAway],
  ['a sheet where the next steps will stand', sheet.id, nearTop],
])('WRK-06 AK5: with %s out of view should say so', (_case, id, place) => {
  places.set(id, place);

  expect(notesAhead(board()).areOutOfView(openRound())).toBe(true);
});

it('WRK-06 AK5: with some sheets in view should move only as far as needed', () => {
  places.set(ownNote.id, farAway);

  notesAhead(board()).show(openRound());

  expect(camera.glideTo).not.toHaveBeenCalled();
  expect(camera.include).toHaveBeenCalledExactlyOnceWith(
    [sheet.id, ownNote.id],
    expect.any(Number),
  );
});

it('WRK-06 AK5: with sheets that have no place yet should leave the view alone', () => {
  places.clear();

  notesAhead(board()).show(openRound());

  expect(camera.glideTo).not.toHaveBeenCalled();
  expect(camera.include).not.toHaveBeenCalled();
});

it('WRK-06 AK5: with no sheet in view should put them in the middle and keep the size', () => {
  places.set(sheet.id, farAway).set(ownNote.id, { ...farAway, x: 5_400 });

  notesAhead(board()).show(openRound());

  expect(camera.glideTo).toHaveBeenCalledExactlyOnceWith({
    center: { x: 5_300, y: 5_100 },
    zoom: calm.view.zoom,
  });
  expect(camera.include).toHaveBeenCalledAfter(camera.glideTo);
});

it('WRK-06 AK5: with something selected should clear it, so that its bar covers no note', () => {
  notesAhead(board()).show(openRound());

  expect(select).toHaveBeenCalledExactlyOnceWith([]);
});

it('WRK-06 AK5: with only the number known should show the area of the round', () => {
  const round = openRound({ others: 'count', area: frame });
  const ahead = notesAhead(board());

  ahead.show(round);

  expect(ahead.areOutOfView(round)).toBe(true);
  expect(camera.include).not.toHaveBeenCalled();
  expect(camera.glideTo).toHaveBeenCalledExactlyOnceWith({
    center: { x: 5_100, y: 5_100 },
    zoom: 1,
  });
});

it('WRK-06 AK5: with only the number on the whole board known should tell no place', () => {
  places.set(ownNote.id, farAway);
  const round = openRound({ others: 'count', area: { type: 'board' } });
  const ahead = notesAhead(board());

  ahead.show(round);

  expect(ahead.areOutOfView(round)).toBe(false);
  expect(camera.include).not.toHaveBeenCalled();
  expect(camera.glideTo).not.toHaveBeenCalled();
});

it('with the board still loading should know of nothing out of view', () => {
  expect(notesAhead(board({ desk: null })).areOutOfView(openRound())).toBe(false);
});

it.each([
  ['no picture yet', board({ state: { engineState: { value: null } } }), middle],
  ['an object that is gone', board(), null],
])('with %s should not take it for seen', (_case, core, rect) => {
  expect(isPlainlySeen(core, rect)).toBe(false);
});

it('BAR-05 AK3: with the strip gone should give the keyboard to the board', () => {
  notesAhead(board()).focusBoard();

  expect(focus).toHaveBeenCalledOnce();
});
