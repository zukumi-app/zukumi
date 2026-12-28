import { markerColors, paperColors } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { Theme } from '../contract.ts';
import type { ColorName } from '../kinds/draw-item.ts';
import { isBrightGround, markerShine, toneOnPaper } from './marker-look.ts';
import { createPalette, parseColor } from './palette.ts';

type Rgb = readonly number[];

/** The same as the graphics card does, channel by channel. */
function marked(below: Rgb, marker: ColorName, ground: Rgb, theme: Theme): Rgb {
  const palette = createPalette(theme);
  const [red = 0, green = 0, blue = 0] = ground;
  const isDark = markerShine[theme] > 0 && isBrightGround([red, green, blue, 1], 1) === false;
  const tone = parseColor(palette.css(isDark ? marker : toneOnPaper(marker)));
  return below.map((value, index) => {
    const own = tone[index] ?? 0;
    return isDark ? Math.max(value, own * markerShine[theme]) : Math.min(value, own);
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

const themes = ['light', 'dark'] as const;
const channelsOf = (theme: Theme, name: ColorName): Rgb =>
  parseColor(createPalette(theme).css(name)).slice(0, 3);
const papers = paperColors.map((color): ColorName => `note-${color}`);
/** The largest difference in one of the three channels, from 0 to 255. */
const difference = (one: Rgb, other: Rgb): number =>
  255 * Math.max(...one.map((value, index) => Math.abs(value - (other[index] ?? 0))));

it.each(themes)(
  'OBJ-06 AK3: with any marker over any paper in the %s scheme should leave text readable',
  (theme) => {
    const grounds: [ColorName, ColorName][] = [
      ['canvas', 'ink'],
      ['raised', 'ink'],
      ...papers.map((paper): [ColorName, ColorName] => [paper, 'note-ink']),
    ];

    const contrasts = markerColors.flatMap((color) =>
      grounds.map(([name, ink]) => {
        const ground = channelsOf(theme, name);
        const shown = (below: Rgb): Rgb => marked(below, `marker-${color}`, ground, theme);
        return contrast(shown(ground), shown(channelsOf(theme, ink)));
      }),
    );

    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
  },
);

it('OBJ-06 AK3: with a marker on a dark board should stand out from it', () => {
  const board = channelsOf('dark', 'canvas');

  const contrasts = markerColors.map((color) =>
    contrast(marked(board, `marker-${color}`, board, 'dark'), board),
  );

  expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(2.5);
});

it.each(themes)(
  'OBJ-06 AK3: with every marker on every ground in the %s scheme should show five different colours',
  (theme) => {
    const smallest = (['canvas', ...papers] as const).map((name) => {
      const ground = channelsOf(theme, name);
      const shown = markerColors.map((color) => marked(ground, `marker-${color}`, ground, theme));
      const all = [ground, ...shown];
      return Math.min(
        ...all.flatMap((one, index) => all.slice(index + 1).map((other) => difference(one, other))),
      );
    });

    expect(Math.min(...smallest)).toBeGreaterThanOrEqual(8);
  },
);
