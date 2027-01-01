import { inkColors, markerColors, toFreeColor } from '@zukumi/model';
import { expect, it } from 'vitest';
import { inkToken, markerToken, paperInkToken, strokeToken } from './colors';
import { standsOut } from './standing-out';

it.each([
  ['ffffff', false, true],
  ['000000', true, false],
  ['7a1f5c', true, false],
  ['ffe14d', false, true],
])(
  'BAR-06 AK1: with #%s should stand out on light bars: %s, on dark ones: %s',
  (digits, light, dark) => {
    const color = `line-${toFreeColor(digits) ?? ''}`;

    expect([standsOut(color, 'light'), standsOut(color, 'dark')]).toEqual([light, dark]);
  },
);

it('BAR-06 AK1: with a named colour for lines and letters should need no contour on a bar', () => {
  const schemes = ['light', 'dark'] as const;

  expect(
    schemes.flatMap((scheme) =>
      inkColors.map(inkToken).filter((token) => !standsOut(token, scheme)),
    ),
  ).toEqual([]);
});

it('should know every colour a button can show', () => {
  const names = [
    ...inkColors.map(paperInkToken),
    ...markerColors.map(markerToken),
    strokeToken('usual') ?? '',
  ];

  expect(() => names.map((token) => standsOut(token, 'dark'))).not.toThrow();
});

it('with a colour that does not exist should say so', () => {
  expect(() => standsOut('line-neon', 'light')).toThrow('line-neon');
});
