import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { leaveSlideGone } from './board-mirror.ts';
import { Selection } from './selection.ts';
import { uncovered } from './uncovered.ts';

/** A note on the slide between two beside it. */
function setUp(): Scene {
  const scene = new Scene(() => undefined);
  scene.load(
    new TestDocument(
      testObject('left', 'note', { x: -900 }),
      testObject('slide', 'frame', { x: 0, width: 600, height: 400 }),
      testObject('on', 'note', { x: 100, y: 50 }),
      testObject('right', 'note', { x: 1200 }),
    ),
  );
  return scene;
}

it.each([
  ['a slide', 'slide', ['slide', 'on']],
  ['no slide', null, ['left', 'slide', 'on', 'right']],
  ['a slide that is gone', 'gone', []],
])('WRK-11 AK1: with %s should tell what can be seen', (...[, slide, expected]) => {
  const { layers } = setUp();
  const isUncovered = uncovered(setUp(), slide);

  const seen = layers.filter(({ rect }) => isUncovered(rect)).map(({ object }) => object.id);

  expect(seen.toSorted()).toEqual(expected.toSorted());
});

it.each([
  ['another slide', 'slide', { ids: ['on'], focus: null }],
  ['a slide that is gone', 'gone', { ids: [], focus: null }],
  ['the slides over', null, { ids: ['on', 'left'], focus: 'left' }],
])('WRK-11 AK1: with %s should let go of what cannot be seen', (_case, slide, expected) => {
  const scene = setUp();
  const selection = new Selection(scene);
  selection.set(['on', 'left'], 'pointer');

  selection.leaveOut(uncovered(scene, slide));

  expect(selection).toMatchObject(expected);
});

it('BAR-01 AK5: with a slide should not lead the keyboard to what is covered', () => {
  const scene = setUp();
  const selection = new Selection(scene);
  const everything = { x: -2000, y: -2000, width: 5000, height: 5000 };
  const isUncovered = uncovered(scene, 'slide');

  const walked = [1, 2, 3].map(() => selection.moveFocus(1, everything, isUncovered));

  expect(walked).toEqual(['slide', 'on', null]);
});

it.each([
  ['the slide deleted', 'gone', { ids: [], focus: null }],
  ['the slide still there', 'slide', { ids: ['on'], focus: 'on' }],
  ['no slide', null, { ids: ['on'], focus: 'on' }],
])('WRK-11 AK3: with %s should tell what stays selected', (_case, slide, expected) => {
  const scene = setUp();
  const selection = new Selection(scene);
  selection.set(['on'], 'pointer');

  leaveSlideGone({ scene, selection, settings: { slide } });

  expect(selection).toMatchObject(expected);
});
