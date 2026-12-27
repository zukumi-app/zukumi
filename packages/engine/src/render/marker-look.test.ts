import { markerColors, paperColors } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { ColorName } from '../kinds/draw-item.ts';
import { markerLook } from './marker-look.ts';
import { createPalette, parseColor } from './palette.ts';

type Rgb = readonly number[];

/** The same as the graphics card does, channel by channel. */
function marked(below: Rgb, marker: Rgb, theme: 'light' | 'dark'): Rgb {
  const { darkening, shine } = markerLook[theme];
  return below.map((value, index) => {
    const tone = marker[index] ?? 0;
    return Math.max(Math.min(value, 1 - (1 - tone) * darkening), tone * shine);
  });
}

function luminance(color: Rgb): number {
  const [red = 0, green = 0, blue = 0] = color.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

it.each(['light', 'dark'] as const)(
  'OBJ-06 AK3: with any marker over any paper in the %s scheme should leave text readable',
  (theme) => {
    const palette = createPalette(theme);
    const channels = (name: ColorName): Rgb => parseColor(palette.css(name)).slice(0, 3);
    const grounds: [ColorName, ColorName][] = [
      ['canvas', 'ink'],
      ...paperColors.map((color): [ColorName, ColorName] => [`note-${color}`, 'note-ink']),
    ];

    const contrasts = markerColors.flatMap((color) => {
      const marker = channels(`marker-${color}`);
      return grounds.map(([ground, ink]) =>
        contrast(marked(channels(ground), marker, theme), marked(channels(ink), marker, theme)),
      );
    });

    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
  },
);
