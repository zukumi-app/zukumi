import type { BoardObject, Rect } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import { withPlatesBelow } from '~/selection/bar-placing';
import { withButtonsBelow } from '~/votes/place';
import { boardObject } from '../test-support';
import { useBoardBarRoom, type BoardBarRoomPart } from './bar-room';

type Surroundings = Parameters<typeof useBoardBarRoom>[0];

beforeEach(() => {
  vi.stubGlobal('computed', computed);
  return () => {
    vi.unstubAllGlobals();
  };
});

const on = { value: true };
const nothing: Rect = { x: 0, y: 0, width: 0, height: 0 };
const box: Rect = { x: 10, y: 20, width: 100, height: 50 };
/** At half the size, with the middle of the board in the middle of the canvas. */
const view = { center: { x: 0, y: 0 }, zoom: 0.5 };
const canvasSize = { width: 800, height: 600 };
const boxOnCanvas: Rect = { x: 405, y: 310, width: 50, height: 25 };

const note = boardObject('note');
const table = boardObject('table');

function room(objects: readonly BoardObject[], changes: Partial<Surroundings> = {}) {
  const selection = objects.map(({ id }) => id);
  return useBoardBarRoom({
    desk: {
      engine: {
        bounds: () => box,
        badgeReach: () => 0,
        lineAreas: () => ({ middle: box, outline: box }),
      },
    },
    state: { engineState: { value: { selection, view } } },
    elements: { canvasSize: { value: canvasSize } },
    objects: { selected: { value: objects } },
    movable: { movable: { value: objects } },
    phase: { mayEdit: on },
    pads: { badges: { value: [] } },
    connecting: { ballot: { bounds: { value: null } } },
    ...changes,
  });
}

it('with a line among the selected objects should keep only the others free', () => {
  expect(room([note, boardObject('connector')]).partsOfSelection()).toEqual([boxOnCanvas]);
});

it.each([
  [50, 50],
  [51, 0],
])('with %i selected objects should look at %i of them', (count, expected) => {
  const objects = Array.from({ length: count }, () => boardObject('note'));

  expect(room(objects).partsOfSelection()).toHaveLength(expected);
});

it('with no picture yet should know no parts', () => {
  const { partsOfSelection } = room([note], { state: { engineState: { value: null } } });

  expect(partsOfSelection()).toEqual([]);
});

it.each<[string, readonly BoardObject[], Partial<Surroundings>, BoardObject | undefined]>([
  ['one object', [note], {}, note],
  ['two objects', [note, table], {}, undefined],
  ['one object and no right to edit', [note], { phase: { mayEdit: { value: false } } }, undefined],
  ['one locked object', [note], { movable: { movable: { value: [] } } }, undefined],
])('with %s should offer to change what is selected alone', (_case, objects, changes, expected) => {
  expect(room(objects, changes).selectedAlone.value).toBe(expected);
});

it.each([
  ['a table', table, table],
  ['a note', note, null],
])('with %s should know whether it has rows', (_case, object, expected) => {
  expect(room([object]).selectedLined.value).toBe(expected);
});

const buttons = withButtonsBelow(nothing).height;

it.each<[string, BoardObject, Partial<Surroundings>, number]>([
  ['a table', table, {}, buttons],
  ['rows', boardObject('lanes', { direction: 'rows' }), {}, buttons],
  ['columns', boardObject('lanes', { direction: 'columns' }), {}, 0],
  ['a vote', note, { connecting: { ballot: { bounds: { value: box } } } }, buttons],
  ['nothing below it', note, {}, 0],
])('with %s should leave room for the buttons there', (_case, object, changes, expected) => {
  expect(room([object], changes).barReach.value).toBe(expected);
});

it('with plates at the selection should leave room for the largest, as large as it is shown', () => {
  const reaches = new Map([
    [note.id, 100],
    [table.id, 300],
    ['other', 900],
  ]);
  const { barReach } = room([note, table], {
    desk: {
      engine: {
        bounds: () => box,
        badgeReach: (id) => reaches.get(id) ?? 0,
        lineAreas: () => null,
      },
    },
    pads: { badges: { value: [...reaches.keys()].map((object) => ({ object })) } },
  });

  expect(barReach.value).toBe(withPlatesBelow(nothing, 150).height);
});

const loose = { object: null, anchor: null, x: 0, y: 0 } as const;
const line = boardObject('connector', {
  start: { ...loose, object: note.id },
  end: { ...loose, x: 200, y: 100 },
});

function lineRoom(
  objects: readonly BoardObject[],
  bounds: Rect,
  outline: Rect = bounds,
): LineRoomValue {
  return room(objects, {
    desk: {
      engine: {
        bounds: () => bounds,
        badgeReach: () => 0,
        lineAreas: () => ({ middle: box, outline }),
      },
    },
  }).selectedLine.value;
}

type LineRoomValue = BoardBarRoomPart['selectedLine']['value'];

it('with one line should name its middle and both ends on the canvas', () => {
  expect(lineRoom([line], box)).toEqual({
    middle: boxOnCanvas,
    outline: boxOnCanvas,
    ends: [boxOnCanvas, { x: 500, y: 350, width: 0, height: 0 }],
    isUpright: false,
  });
});

it('OBJ-04 AK5: with a text higher than its level line should keep the bar clear of the text', () => {
  const flat = { ...box, y: 45, height: 0 };
  const text = { ...box, y: -55, height: 200 };

  const found = lineRoom([line], flat, text);

  expect(found?.outline).toEqual({ x: 405, y: 272.5, width: 50, height: 100 });
  expect(found?.isUpright).toBe(false);
});

it('with a line from top to bottom should say so', () => {
  expect(lineRoom([line], { ...box, height: 400 })?.isUpright).toBe(true);
});

it.each([
  ['a line and a note', [line, note]],
  ['a note', [note]],
])('with %s should know no room beside a line', (_case, objects) => {
  expect(lineRoom(objects, box)).toBeNull();
});
