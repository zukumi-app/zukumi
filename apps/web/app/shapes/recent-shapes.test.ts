import { expect, it } from 'vitest';
import { withRecent } from './recent-shapes';

it('OBJ-03: with a shape used again should move it to the front', () => {
  expect(withRecent(['star', 'arrow', 'ellipse'], 'arrow')).toEqual(['arrow', 'star', 'ellipse']);
});

it('OBJ-03: with a sixth shape should forget the one not used for longest', () => {
  const recent = ['star', 'arrow', 'ellipse', 'diamond', 'hexagon'] as const;

  expect(withRecent(recent, 'cylinder')).toEqual([
    'cylinder',
    'star',
    'arrow',
    'ellipse',
    'diamond',
  ]);
});
