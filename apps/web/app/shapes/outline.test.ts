import { shapeVariants } from '@zukumi/model';
import { expect, it } from 'vitest';
import { iconOutline } from './outline';

it('OBJ-03: with a rectangle should lie in the middle of the icon in its usual proportions', () => {
  expect(iconOutline('rectangle')).toBe('M2.00 4.67L18.00 4.67L18.00 15.33L2.00 15.33Z');
});

it.each(shapeVariants)('OBJ-03: with %s should stay within the icon', (variant) => {
  const numbers =
    iconOutline(variant)
      .match(/\d+\.\d+/g)
      ?.map(Number) ?? [];

  expect(numbers.length).toBeGreaterThan(4);
  expect(Math.min(...numbers)).toBeGreaterThanOrEqual(2);
  expect(Math.max(...numbers)).toBeLessThanOrEqual(18);
});
