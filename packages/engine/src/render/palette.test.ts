import { inkColors, markerColors, paperColors, personColors, type PaperColor } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { inkName } from '../kinds/ink-name.ts';
import { createPalette, parseColor } from './palette.ts';

describe('palette', () => {
  it.each(['light', 'dark'] as const)('with the %s scheme should know every colour', (theme) => {
    const palette = createPalette(theme);
    const names = [
      ...paperColors.map((color) => `note-${color}` as const),
      ...paperColors.map((color) => `note-back-${color}` as const),
      ...inkColors.map(inkName),
      ...inkColors.flatMap((color) => (color === 'ink' ? [] : [`note-text-${color}` as const])),
      ...markerColors.map((color) => `marker-${color}` as const),
      ...personColors.map((color) => `person-${color}` as const),
      ...(['ink-soft', 'canvas', 'selection', 'focus', 'note-ink', 'note-meta'] as const),
    ];

    expect(names.map((name) => palette.css(name)).every((value) => value.length > 0)).toBe(true);
  });

  it('PER-06 AK2: with another scheme should change ink but not the writing on paper', () => {
    const [light, dark] = [createPalette('light'), createPalette('dark')];

    expect(light.css('ink')).not.toBe(dark.css('ink'));
    expect(light.css('note-ink')).toBe(dark.css('note-ink'));
  });

  it('with a colour and an opacity should pack red first and alpha last', () => {
    const packed = createPalette('light').packed('note-white', 0.5);

    expect(packed.toString(16)).toBe('80ffffff');
  });

  it.each(['light', 'dark'] as const)(
    'WRK-04 AK4: with the back of paper in the %s scheme should be darker than its front',
    (theme) => {
      const palette = createPalette(theme);
      const lightOf = (name: `note-${PaperColor}` | `note-back-${PaperColor}`): number => {
        const [red, green, blue] = parseColor(palette.css(name));
        return red + green + blue;
      };

      const lighter = paperColors.filter(
        (color) => lightOf(`note-back-${color}`) >= lightOf(`note-${color}`),
      );

      expect(lighter).toEqual([]);
    },
  );

  it('WRK-09 AK4: with a figure should only have an edge on a dark board', () => {
    const [light, dark] = [createPalette('light'), createPalette('dark')];

    expect(light.packed('person-edge')).toBe(0);
    expect(dark.packed('person-edge')).toBe(dark.packed('ink'));
  });

  it.each(paperColors)(
    'PER-06 AK2: with %s paper should draw it muted in the dark scheme',
    (color) => {
      const lightOf = (theme: 'light' | 'dark'): number => {
        const [red, green, blue] = parseColor(createPalette(theme).css(`note-${color}`));
        return red + green + blue;
      };

      expect(lightOf('dark')).toBeLessThan(lightOf('light'));
    },
  );

  it('with a transparent token should read its alpha', () => {
    const [, , , alpha] = createPalette('light').shadowNear;

    expect(alpha).toBe(0.1);
  });

  it('with something else than a colour should fail', () => {
    expect(() => parseColor('straw')).toThrow('is no colour');
  });
});
