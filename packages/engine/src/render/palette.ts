import { tokens } from '@zukumi/design';
import { isFreeColor } from '@zukumi/model';
import type { Theme } from '../contract.ts';
import type { ColorName } from '../kinds/draw-item.ts';

type Colors = Readonly<Record<string, string>>;

/** The design tokens of one colour scheme. */
export interface Palette {
  readonly theme: Theme;
  /** Value for style sheets and the canvas context. */
  css: (name: ColorName) => string;
  /** Red, green, blue and alpha as the bytes of one number, red first in memory. */
  packed: (name: ColorName, opacity?: number) => number;
  readonly gridDot: Rgba;
  readonly ground: Rgba;
  readonly shadowNear: Rgba;
  readonly shadowFar: Rgba;
  readonly paperEdge: Rgba;
}

/** Each from 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** On dark paper every word has the brightest tone, because the paper can be of any shade. */
const brightInks: Colors = {
  ...tokens.colors.line.dark,
  ink: tokens.colors.dark.ink,
  meta: tokens.colors.dark.ink,
};

/** For what only one of the schemes shows. */
const INVISIBLE = 'transparent';

export function createPalette(theme: Theme): Palette {
  const { note, line, marker, markerPaper, person } = tokens.colors;
  const scheme = tokens.colors[theme];
  const shaded = (paper: string): string => covered(paper, note[theme].backShade);
  const behind = Object.entries(note[theme]).map(([name, paper]) => [name, shaded(paper)] as const);
  const groups: Readonly<Record<string, Colors>> = {
    note: note[theme],
    'note-back': Object.fromEntries(behind),
    'note-text': note.text,
    'note-bright': brightInks,
    line: line[theme],
    marker,
    'marker-paper': theme === 'dark' ? markerPaper : marker,
    person,
  };
  /** Tokens whose names consist of two words. */
  const named: Partial<Record<ColorName, string>> = {
    'ink-soft': scheme.inkSoft,
    'frame-line': scheme.frameLine,
    'person-edge': theme === 'dark' ? scheme.ink : INVISIBLE,
  };
  const own: Colors = scheme;
  const known = new Map<ColorName, Rgba>();

  function css(name: ColorName): string {
    const parts = name.split('-');
    const color = parts.pop() ?? '';
    const group = parts.join('-');
    if (isFreeColor(color)) return group === 'note-back' ? shaded(color) : color;
    const value = named[name] ?? groups[group]?.[color] ?? own[name];
    if (value === undefined) throw new Error(`There is no colour "${name}".`);
    return value;
  }

  return {
    theme,
    css,
    packed(name, opacity = 1) {
      const color = known.get(name) ?? parseColor(css(name));
      known.set(name, color);
      const [red, green, blue, alpha] = color.map((part) => Math.round(part * 255));
      const visible = Math.round((alpha ?? 255) * opacity);
      return ((visible << 24) | ((blue ?? 0) << 16) | ((green ?? 0) << 8) | (red ?? 0)) >>> 0;
    },
    gridDot: parseColor(scheme.gridDot),
    ground: parseColor(scheme.canvas),
    shadowNear: parseColor(scheme.shadowNear),
    shadowFar: parseColor(scheme.shadowFar),
    paperEdge: parseColor(note[theme].edgeShade),
  };
}

/** Value of a colour that looks the same in every scheme. `null` if the scheme decides. */
export function lastingColor(name: string): string | null {
  const start = name.lastIndexOf('-') + 1;
  const [group, color] = [name.slice(0, start), name.slice(start)];
  if (isFreeColor(color)) return color;
  return group === 'note-bright-' ? (brightInks[color] ?? null) : null;
}

/** A colour with a translucent one over it. */
function covered(below: string, shade: string): string {
  const [first, second] = [parseColor(below), parseColor(shade)];
  const share = second[3];
  const digits = [0, 1, 2].map((index) => {
    const part = (first[index] ?? 0) * (1 - share) + (second[index] ?? 0) * share;
    return Math.round(255 * part)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${digits.join('')}`;
}

/** Reads the two notations the tokens use: six hexadecimal digits, or a list with alpha. */
export function parseColor(value: string): Rgba {
  if (value === INVISIBLE) return [0, 0, 0, 0];
  const digits = /^#([\da-f]{6})$/i.exec(value)?.[1];
  if (digits !== undefined) {
    const partAt = (start: number): number =>
      Number.parseInt(digits.slice(start, start + 2), 16) / 255;
    return [partAt(0), partAt(2), partAt(4), 1];
  }
  const [red, green, blue, alpha] = (value.match(/[\d.]+/g) ?? []).map(Number);
  if (red === undefined || green === undefined || blue === undefined) {
    throw new Error(`"${value}" is no colour.`);
  }
  return [red / 255, green / 255, blue / 255, alpha ?? 1];
}
