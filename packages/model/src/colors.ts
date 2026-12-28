import { tokens } from '@zukumi/design';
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
