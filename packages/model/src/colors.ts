import { contrast, tokens } from '@zukumi/design';
import { z } from 'zod';
import { keysOf } from './typed-object.ts';

const { note, line } = tokens.colors;

type NoteTone = keyof typeof note.light;
type LineColor = keyof typeof line.light;
type PersonTone = keyof typeof tokens.colors.person;

const noteInks = ['ink', 'meta', 'edgeShade', 'backShade'] as const satisfies readonly NoteTone[];

export type PaperColor = Exclude<NoteTone, (typeof noteInks)[number]>;
export type InkColor = 'ink' | LineColor;
export type MarkerColor = keyof typeof tokens.colors.marker;
export type PersonColor = Exclude<PersonTone, 'onPerson'>;

export const paperColors: readonly PaperColor[] = keysOf(note.light).filter(isPaperColor);
export const inkColors: readonly InkColor[] = ['ink', ...keysOf(line.light)];
export const markerColors: readonly MarkerColor[] = keysOf(tokens.colors.marker);
export const personColors: readonly PersonColor[] = keysOf(tokens.colors.person).filter(
  (tone) => tone !== 'onPerson',
);

function isPaperColor(tone: NoteTone): tone is PaperColor {
  return !noteInks.some((ink) => ink === tone);
}

/** A colour somebody has mixed: # and six digits in small letters. It looks the same in every scheme. */
export type FreeColor = `#${string}`;
const freeColorPattern = /^#[\da-f]{6}$/;

/** What people can choose: a name from the design, or a colour of their own. */
export type AnyPaper = PaperColor | FreeColor;
export type AnyInk = InkColor | FreeColor;
export type AnyMarker = MarkerColor | FreeColor;

const freeColorSchema = z.custom<FreeColor>(
  (value) => typeof value === 'string' && freeColorPattern.test(value),
);
export const anyPaperSchema = z.union([z.enum(paperColors), freeColorSchema]);
export const anyInkSchema = z.union([z.enum(inkColors), freeColorSchema]);
export const anyMarkerSchema = z.union([z.enum(markerColors), freeColorSchema]);

export function isFreeColor(color: string): color is FreeColor {
  return freeColorPattern.test(color);
}

/** Reads what somebody has typed, with or without #, also in three digits. `null` if it is no colour. */
export function toFreeColor(typed: string): FreeColor | null {
  const digits = typed.trim().replace(/^#/, '').toLowerCase();
  const all = digits.length === 3 ? digits.replace(/./g, (digit) => digit + digit) : digits;
  const color = `#${all}` as const;
  return isFreeColor(color) ? color : null;
}

/** Whether bright letters are easier to read on it than dark ones. */
export function isDarkPaper(color: AnyPaper): boolean {
  if (!isFreeColor(color)) return false;
  return contrast(color, brightInk) > contrast(color, darkInk);
}

const [darkInk, brightInk] = [note.light.ink, tokens.colors.dark.ink];
