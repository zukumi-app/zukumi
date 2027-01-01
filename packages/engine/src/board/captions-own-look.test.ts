import {
  captionField,
  changedObject,
  withCaptionLook,
  type CaptionPlace,
  type ObjectOf,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { centerOf } from '../geometry.ts';
import { captionsSplit } from './captions.ts';
import {
  type Board,
  drag,
  first,
  line,
  nudge,
  nudged,
  placeAfter,
  second,
  setUpLine,
} from './test-support/captions.ts';

const own = { textDirection: 'along', fontSize: 40, ownLook: true } as const;

function connectorOn({ scene }: Board): ObjectOf<'connector'> {
  const object = scene.get('c')?.object;
  if (object?.kind !== 'connector') throw new Error('There is no connector');
  return object;
}

/** The size of its letters, its turn and its middle for every text that is drawn. */
function drawn({ scene }: Board): unknown[] {
  const entry = scene.get('c');
  if (entry === undefined) throw new Error('There is no connector');
  scene.layOut(entry);
  const places = scene.captionsOf(entry).map(({ box }) => Math.round(centerOf(box).x));
  const texts = scene.groupOf(entry).items.filter((item) => item.type === 'text');
  return texts.map(({ text, turn }, index) => [text.layout.fontSize, turn, places[index]]);
}

const upright = {
  start: { object: null, anchor: null, x: 0, y: 0 },
  end: { object: null, anchor: null, x: 0, y: 400 },
};

it('OBJ-04 AK21: with a look of its own should draw only this text differently', () => {
  const texts = { [first]: ['Yes', { at: 0.25, ...own }], [second]: ['No', { at: 0.75 }] } as const;
  const board = setUpLine(line(texts, { ...upright, fontSize: 16 }));

  expect(drawn(board)).toEqual([
    [40, -Math.PI / 2, 0],
    [16, 0, 0],
  ]);
});

it('OBJ-04 AK21: with the size of a text changed on the board should draw it anew', () => {
  const board = setUpLine(line({ [first]: ['Yes', { at: 0.25 }] }, { fontSize: 16 }));
  const before = drawn(board);
  const connector = connectorOn(board);
  const larger = withCaptionLook(connector.props, captionField(first), { fontSize: 40 });

  board.scene.override('c', changedObject(connector, larger));

  expect(before).toEqual([[16, 0, 100]]);
  expect(drawn(board)).toEqual([[40, 0, 100]]);
});

it('OBJ-04 AK20: with larger letters of its own should be chosen where only they reach', () => {
  const hitAt = (place: Partial<CaptionPlace>): string | null => {
    const board = setUpLine(line({ [first]: ['Yes', { at: 0.5, ...place }] }, { fontSize: 16 }));
    const entry = board.scene.get('c');
    return entry === undefined ? null : board.scene.fieldAt(entry, { x: 200, y: 80 });
  };

  expect(hitAt({})).toBeNull();
  expect(hitAt({ fontSize: 40 })).toBe(captionField(first));
});

it.each([
  ['along the line', [700, 405], 0],
  ['away from it', [600, 340], -24],
] as const)('OBJ-04 AK21: with a drag %s should keep the look of the text', (_, to, offset) => {
  const board = setUpLine(line({ [first]: ['Yes', { at: 0.25, ...own }] }));

  drag(board, 600, to);

  expect(placeAfter(board)).toMatchObject({ offset, ...own });
});

it('OBJ-04 AK21: with an arrow key should keep the look of the text', () => {
  expect(nudged({ at: 0.25, ...own }, nudge(4, 0))).toEqual({ at: 0.26, offset: 0, ...own });
});

it('OBJ-04 AK21: with only this text across the line should keep its reading direction', () => {
  const place = { at: 0.25, offset: 6, textDirection: 'across' } as const;

  expect(nudged(place, nudge(0, -6))).toEqual({ ...place, offset: 0, side: 'right' });
});

it('OBJ-04 AK21: with the line cut in two should take the look along with each text', () => {
  const texts = {
    [first]: ['Yes', { at: 0.2, ...own }],
    [second]: ['No', { at: 0.8, fontSize: 12 }],
  } as const;
  const connector = connectorOn(setUpLine(line(texts)));

  const { before, behind } = captionsSplit(connector, { at: 0.5, from: 0.4, to: 0.6 }, 'd');

  expect(before[`captions/${first}`]).toEqual({ at: 0.5, offset: 0, ...own });
  expect(behind[`captions/${second}`]).toEqual({ at: 0.5, offset: 0, fontSize: 12 });
});
