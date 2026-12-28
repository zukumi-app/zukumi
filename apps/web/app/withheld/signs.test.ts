import { orderBetween, type BoardObject, type WithheldContents } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { countLyingOn, holdsProtected, namedHider, signsOf } from './signs';

const canvas = { width: 1_000, height: 800 };
/** The middle of the board lies in the middle of the canvas. */
const view = { center: { x: 0, y: 0 }, zoom: 1 };
const size = { width: 400, height: 200 };
const above = orderBetween('V00000', null);

const veiled = (props = {}): BoardObject =>
  boardObject('frame', { ...size, isVeiled: true, ...props }, { id: 'frame' });
const hidden = boardObject('note', { x: 100, y: 0 }, { id: 'note' });
const contents: WithheldContents = {
  id: 'frame',
  type: 'frame',
  hiddenBy: null,
  objects: [boardObject('note', { parent: 'frame' })],
};
const jonas: PersonRef = { id: 'jonas', name: 'Jonas Perlich', color: 'ocean', label: null };
const single: WithheldContents = { id: 'note', type: 'object', hiddenBy: null, objects: [hidden] };

it('WRK-13 AK1: with contents the person may see should mark the frame as theirs', () => {
  const signs = signsOf(viewOf(veiled()), [contents], view, canvas);

  expect(signs).toMatchObject([
    { object: { id: 'frame' }, part: contents, rect: { x: 500, y: 400, ...size } },
  ]);
});

it('WRK-13 AK2: with contents of somebody else should only mark that something is hidden', () => {
  const signs = signsOf(viewOf(veiled()), [], view, canvas);

  expect(signs).toMatchObject([{ object: { id: 'frame' }, part: null }]);
});

it('ZUS-11 AK2: with a single hidden object should mark the place where it was', () => {
  const signs = signsOf(viewOf(), [single], view, canvas);

  expect(signs).toMatchObject([{ object: { id: 'note' }, part: single, rect: { x: 600, y: 400 } }]);
});

it.each([
  ['WRK-13 AK1: with contents somebody else has hidden should name them', 'mira', true, jonas],
  ['WRK-13 AK1: with contents the person has hidden should name nobody', 'jonas', true, null],
  ['WRK-04 AK13: with incognito should not name who has hidden something', 'mira', false, null],
])('%s', (_title, own, mayName, expected) => {
  expect(namedHider({ ...contents, hiddenBy: jonas }, own, mayName)).toEqual(expected);
});

it.each([
  ['the frame out of view', veiled({ x: 5_000 }), view],
  ['the frame too small to read', veiled(), { ...view, zoom: 0.05 }],
  ['an ordinary frame', veiled({ isVeiled: false }), view],
])('with %s should mark nothing', (_case, frame, seen) => {
  expect(signsOf(viewOf(frame), [], seen, canvas)).toEqual([]);
});

it('with the frame gone should mark nothing', () => {
  expect(signsOf(viewOf(), [contents], view, canvas)).toEqual([]);
});

const isProtected = { protected: true };
const inside = boardObject('note', { parent: 'frame', ...isProtected }, { id: 'note' });
it.each([
  ['the frame itself', [veiled({ isVeiled: false, ...isProtected })], [], true],
  ['something in the frame', [veiled({ isVeiled: false }), inside], [], true],
  ['something hidden in the frame', [veiled()], [{ ...contents, objects: [inside] }], true],
  ['something next to the frame', [veiled(), boardObject('note', isProtected)], [], false],
])(
  'WRK-13 AK1, ZFL-09 AK2: with %s protected should know whether it takes full access',
  (_case, objects, parts, expected) => {
    const [frame = veiled()] = objects;

    expect(holdsProtected(frame, viewOf(...objects), parts)).toBe(expected);
  },
);

it('WRK-13 AK3: with objects that only lie on the frame should count them', () => {
  const frame = boardObject('frame', { ...size, x: 0, y: 0 }, { id: 'frame' });
  const objects = [
    boardObject('note', { x: 10, y: 10, parent: 'frame', order: above }),
    boardObject('note', { x: 300, y: 100, order: above }),
    boardObject('note', { x: 5_000, y: 0, order: above }),
    boardObject('note', { x: 20, y: 20, order: orderBetween(null, 'V00000') }),
  ];

  expect(countLyingOn(frame, viewOf(frame, ...objects))).toBe(1);
});
