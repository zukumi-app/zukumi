import { tokens } from '@zukumi/design';
import { toFreeColor, type FreeColor } from '@zukumi/model';

const { note, line, marker, light } = tokens.colors;
const families: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  note: note.light,
  line: line.light,
  marker,
};

/** The code of a colour in the light scheme. Letters on paper begin with the colour of the lines. */
function codeOf(token: string): FreeColor | null {
  if (token === 'ink' || token === 'note-ink') return toFreeColor(light.ink);
  const [family = '', name = ''] = token.replace('note-text-', 'line-').split('-');
  return toFreeColor(families[family]?.[name] ?? '');
}

/** How much of white or black goes into a colour. */
const shares = { lighter: 0.5, darker: 0.25 } as const;
export type Tone = keyof typeof shares;

/**
 * A lighter or darker tone of a named colour, the same in both schemes. `null` for no colour, and where
 * there is none beyond it.
 */
export function toneOf(token: string | null, tone: Tone): FreeColor | null {
  const color = token === null ? null : codeOf(token);
  if (color === null) return null;
  const goal = tone === 'lighter' ? 255 : 0;
  const channels = [1, 3, 5].map((at) => {
    const value = Number.parseInt(color.slice(at, at + 2), 16);
    return Math.round(value + (goal - value) * shares[tone])
      .toString(16)
      .padStart(2, '0');
  });
  const mixed = toFreeColor(channels.join(''));
  return mixed === color ? null : mixed;
}
