import { tokens } from '@zukumi/design';
import { inkColors, paperColors } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { Curl } from '../kinds/curl.ts';
import { createPalette, parseColor, type Rgba } from './palette.ts';
import { paperLook } from './paper-look.ts';
import { heightAt, lightAt } from './paper-light.ts';
import { range } from '../range.ts';

const strongest: readonly Curl[] = [
  { left: 1, right: 1 },
  { left: 1, right: 0.25 },
  { left: 0.25, right: 1 },
];
/** Height of the line with names and labels, in board units. */
const footer = 24;
const steps = range(32).map((index) => index / 31);
const lights = strongest.flatMap((curl) =>
  steps.flatMap((u) => steps.map((v) => lightAt(curl, u, v, paperLook))),
);

/** Contrast ratio as defined by WCAG 2.2. */
function contrast(first: Rgba, second: Rgba): number {
  const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: Rgba): number {
  const [red = 0, green = 0, blue = 0] = color.map((share) =>
    share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function lit([red, green, blue, alpha]: Rgba, light: number): Rgba {
  return [Math.min(1, red * light), Math.min(1, green * light), Math.min(1, blue * light), alpha];
}

describe.each(['light', 'dark'] as const)('in the %s scheme', (theme) => {
  it.each(paperColors)('NOT-14 AK4: with %s should keep text readable everywhere', (color) => {
    const palette = createPalette(theme);
    const paper = parseColor(palette.css(`note-${color}`));
    const inks = inkColors.map((ink) =>
      parseColor(palette.css(ink === 'ink' ? 'note-ink' : `note-text-${ink}`)),
    );

    const contrasts = inks.flatMap((ink) =>
      lights.map((light) => contrast(lit(paper, light), ink)),
    );

    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(paperColors)(
    'NOT-14 AK4: with %s should keep the footer readable everywhere',
    (color) => {
      const palette = createPalette(theme);
      const paper = parseColor(palette.css(`note-${color}`));
      const words = parseColor(palette.css('note-meta'));
      const { height } = tokens.components.note;
      const places = steps.flatMap((u) => steps.map((step) => ({ u, step })));
      const inFooter = strongest.flatMap((curl) =>
        places.map(({ u, step }) => lightAt(curl, u, 1 - (step * footer) / height, paperLook)),
      );

      const contrasts = inFooter.map((light) => contrast(lit(paper, light), words));

      expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

it('NOT-14 AK2: with the strongest bend should stay within the limits of the light', () => {
  expect(Math.min(...lights)).toBeGreaterThanOrEqual(paperLook.darkest);
  expect(Math.max(...lights)).toBeLessThanOrEqual(paperLook.lightest);
});

it('NOT-14 AK2: with a bent sheet should show a darker hollow and a lighter edge', () => {
  const curl = { left: 1, right: 1 };

  const [hollow, edge] = [0.5, 1].map((v) => lightAt(curl, 0.5, v, paperLook));

  expect(hollow).toBeLessThan(0.95);
  expect(edge).toBe(paperLook.lightest);
});

it('NOT-14 AK2: with the adhesive edge should lie flat and keep its colour', () => {
  const curl = { left: 1, right: 0.5 };

  expect(heightAt(curl, 0.3, 0, paperLook)).toBe(0);
  expect(lightAt(curl, 0.3, 0, paperLook)).toBe(1);
});

it('NOT-14 AK2: with both corners raised should curve the lower edge towards the middle', () => {
  const heights = [0, 0.5, 1].map((u) => heightAt({ left: 0.6, right: 1 }, u, 1, paperLook));

  expect(heights).toEqual([0.6, 0.4, 1]);
});
