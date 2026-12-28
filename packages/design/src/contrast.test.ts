import { describe, expect, it } from 'vitest';
import { tokens } from './index.ts';

const schemes = ['light', 'dark'] as const;
const surfaces = ['ground', 'surface', 'raised', 'sunken', 'canvas', 'hover'] as const;
const textRoles = ['ink', 'inkSoft', 'signal', 'danger', 'warning', 'success'] as const;
const textPairs = [
  ['onFill', 'fill'],
  ['onActive', 'active'],
  ['onSignal', 'signal'],
  ['onSignalSoft', 'signalSoft'],
  ['onDanger', 'danger'],
  ['onNotice', 'notice'],
  ['noticeSignal', 'notice'],
] as const;
const graphicPairs = [
  ['frameLine', 'canvas'],
  ['selection', 'canvas'],
  ['noticeFocus', 'notice'],
  ['onDisabled', 'disabled'],
] as const;
const noteColors = ['straw', 'salmon', 'mint', 'sky', 'lilac', 'sand', 'mist', 'white'] as const;

type Rgb = [number, number, number];

function channels(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function linearShare(channel: number): number {
  const share = channel / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

function linear(hex: string): Rgb {
  const [red, green, blue] = channels(hex);
  return [linearShare(red), linearShare(green), linearShare(blue)];
}

/** Contrast ratio as defined by WCAG 2.2. */
function contrast(first: string, second: string): number {
  const luminance = (hex: string) => {
    const [red, green, blue] = linear(hex);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, light = 0] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

/** Colour difference in CIELAB, CIE76 with the D65 white point. */
function difference(first: string, second: string): number {
  const lab = (hex: string): Rgb => {
    const [red, green, blue] = linear(hex);
    const root = (value: number) =>
      value > 216 / 24389 ? Math.cbrt(value) : ((24389 / 27) * value + 16) / 116;
    const x = root((0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047);
    const y = root(0.2126729 * red + 0.7151522 * green + 0.072175 * blue);
    const z = root((0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [a, b] = [lab(first), lab(second)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe.each(schemes)('in the %s scheme', (scheme) => {
  const colors = tokens.colors[scheme];
  const notes = tokens.colors.note[scheme];
  const lines = Object.entries(tokens.colors.line[scheme]);

  it.each(surfaces.flatMap((surface) => textRoles.map((role) => [role, surface] as const)))(
    'BAR-06 AK1: with %s on %s should reach 4.5:1',
    (role, surface) => {
      expect(contrast(colors[role], colors[surface])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(textPairs)('BAR-06 AK1: with %s on %s should reach 4.5:1', (text, background) => {
    expect(contrast(colors[text], colors[background])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(
    noteColors.flatMap((note) => (['ink', 'meta'] as const).map((role) => [role, note] as const)),
  )('BAR-06 AK1: with note %s on %s should reach 4.5:1', (role, note) => {
    expect(contrast(notes[role], notes[note])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(
    noteColors.flatMap((note) =>
      Object.entries(tokens.colors.note.text).map(([name, color]) => [name, note, color] as const),
    ),
  )('BAR-06 AK1: with %s text on %s paper should reach 4.5:1', (_name, note, color) => {
    expect(contrast(color, notes[note])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(
    surfaces.flatMap((surface) =>
      (['edge', 'focus'] as const).map((role) => [role, surface] as const),
    ),
  )('BAR-06 AK1: with %s on %s should reach 3:1', (role, surface) => {
    expect(contrast(colors[role], colors[surface])).toBeGreaterThanOrEqual(3);
  });

  it.each(surfaces)(
    'BAR-09 AK1: with stronger contrast on %s should reach 7:1 for text and edges',
    (surface) => {
      // Soft text and edges then have the colour of all other text.
      expect(contrast(colors.ink, colors[surface])).toBeGreaterThanOrEqual(7);
    },
  );

  it.each(graphicPairs)('BAR-06 AK1: with %s on %s should reach 3:1', (graphic, background) => {
    expect(contrast(colors[graphic], colors[background])).toBeGreaterThanOrEqual(3);
  });

  it.each(lines)(
    'BAR-06 AK1: with line colour %s as text on the canvas should reach 4.5:1',
    (_name, color) => {
      expect(contrast(color, colors.canvas)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

const { onPerson, ...people } = tokens.colors.person;

it.each(Object.entries(people))(
  'BAR-06 AK1: with initials on %s should reach 4.5:1',
  (_name, color) => {
    expect(contrast(onPerson, color)).toBeGreaterThanOrEqual(4.5);
  },
);

it.each(Object.entries(people))(
  'with person colour %s should differ clearly from signal, danger and selection',
  (_name, color) => {
    const { signal, danger, selection } = tokens.colors.light;

    const distances = [signal, danger, selection].map((role) => difference(color, role));

    expect(Math.min(...distances)).toBeGreaterThanOrEqual(18);
  },
);

it('with black on white should calculate the known ratio of 21:1', () => {
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21);
});

it('with two similar greys should fall below the text threshold', () => {
  expect(contrast('#777777', '#888888')).toBeLessThan(4.5);
});
