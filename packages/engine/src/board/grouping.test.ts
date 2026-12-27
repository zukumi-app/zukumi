import type { Id } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { openLevels, unitOf } from './grouping.ts';

/** The outer group holds an inner one and an object of its own. */
function nestedGroups(): Scene {
  const scene = new Scene(() => undefined);
  scene.load(
    new TestDocument(
      testObject('a', 'note', { groups: ['outer', 'inner'] }),
      testObject('b', 'note', { groups: ['outer', 'inner'] }),
      testObject('c', 'note', { groups: ['outer'] }),
      testObject('free', 'note'),
    ),
  );
  return scene;
}

describe('what a click on a member of a group selects', () => {
  it.each<{ name: string; object: Id; selected: Id[]; unit: Id[] }>([
    { name: 'nothing selected', object: 'a', selected: [], unit: ['a', 'b', 'c'] },
    {
      name: 'the whole group selected',
      object: 'a',
      selected: ['a', 'b', 'c'],
      unit: ['a', 'b', 'c'],
    },
    {
      name: 'a single object of the inner group selected',
      object: 'b',
      selected: ['a'],
      unit: ['b'],
    },
    { name: 'only the outer group open', object: 'a', selected: ['c'], unit: ['a', 'b'] },
    { name: 'an object without a group', object: 'free', selected: ['a'], unit: ['free'] },
  ])('ZFL-04 AK3, ZFL-08 AK2: with $name should select $unit', ({ object, selected, unit }) => {
    const scene = nestedGroups();

    const ids = unitOf(object, new Set(selected), scene);

    expect([...ids].sort()).toEqual(unit);
  });
});

describe('open groups around a selection', () => {
  it.each<{ name: string; selected: Id[]; levels: number }>([
    { name: 'nothing selected', selected: [], levels: 0 },
    { name: 'the whole outer group', selected: ['a', 'b', 'c'], levels: 0 },
    { name: 'the inner group', selected: ['a', 'b'], levels: 1 },
    { name: 'a single object of the inner group', selected: ['a'], levels: 2 },
    { name: 'objects of different groups', selected: ['a', 'free'], levels: 0 },
  ])('ZFL-08 AK2: with $name should count $levels', ({ selected, levels }) => {
    const scene = nestedGroups();

    const count = openLevels(new Set(selected), scene);

    expect(count).toBe(levels);
  });
});
