import { applyStyle } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { cornersAt, cornersFor, edgeAt, edgeFor } from './frame-looks';
import { sharedStyle, styleOperations } from './shared-style';

const frameWith = (props: Record<string, unknown>, id = 'f') => boardObject('frame', props, { id });
const receipt = frameWith({ edgeBottom: 'zigzag' });

it.each([
  ['all', undefined],
  ['top', 'smooth'],
  ['right', 'smooth'],
  ['bottom', 'zigzag'],
  ['left', 'smooth'],
] as const)('OBJ-05: with one zigzag side should name the edge for %s', (side, edge) => {
  expect(edgeAt(sharedStyle([receipt]), side)).toBe(edge);
});

it('OBJ-05: with an edge for one side should leave the others alone', () => {
  expect(styleOperations([frameWith({ edgeTop: 'wavy' })], edgeFor('torn', 'bottom'))).toEqual([
    { op: 'set', object: 'f', props: { edgeBottom: 'torn' } },
  ]);
});

it('OBJ-05: with an edge for all sides should change those that differ', () => {
  expect(styleOperations([receipt], edgeFor('smooth', 'all'))).toEqual([
    { op: 'set', object: 'f', props: { edgeBottom: 'smooth' } },
  ]);
});

it('OBJ-05: with frames that differ at a side should name no edge there', () => {
  const style = sharedStyle([receipt, frameWith({}, 'g')]);

  expect([edgeAt(style, 'bottom'), edgeAt(style, 'top')]).toEqual([undefined, 'smooth']);
});

it('OBJ-05: with the same edge on all sides should name it for all', () => {
  const torn = frameWith({ ...edgeFor('torn', 'all') });

  expect(edgeAt(sharedStyle([torn]), 'all')).toBe('torn');
  expect(edgeAt(sharedStyle([torn, frameWith({}, 'g')]), 'all')).toBeUndefined();
});

it.each([
  ['all', undefined],
  ['top', 'rounder'],
  ['right', undefined],
  ['bottom', 'square'],
  ['left', undefined],
] as const)(
  'OBJ-05: with only the upper corners round should name those for %s',
  (side, corners) => {
    const tab = frameWith({ corners: 'rounder', cornersAt: 'top' });

    expect(cornersAt(sharedStyle([tab]), side)).toBe(corners);
  },
);

it.each(['all', 'top', 'right', 'bottom', 'left'] as const)(
  'OBJ-05: with the same corners everywhere should name them for %s',
  (side) => {
    expect(cornersAt(sharedStyle([frameWith({ corners: 'round' })]), side)).toBe('round');
    const square = frameWith({ corners: 'square', cornersAt: 'top' });
    expect(cornersAt(sharedStyle([square]), side)).toBe('square');
  },
);

it('OBJ-05: with corners chosen for a side and then for all should make all of them round', () => {
  const tab = frameWith(applyStyle(receipt, cornersFor('round', 'top')));

  expect(applyStyle(tab, cornersFor('round', 'all'))).toEqual({
    ...{ corners: 'round', cornersAt: 'all' },
  });
});
