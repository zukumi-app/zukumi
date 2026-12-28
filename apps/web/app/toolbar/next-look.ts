import { fillToken, inkToken, strokeToken } from '../selection/colors';
import type { ToolDefaults } from './templates';

type Translate = (
  key:
    | `color.${ToolDefaults['text']['color']}`
    | `color.${ToolDefaults['shape']['fill']}`
    | `note.${ToolDefaults['note']['format']}`
    | `variant.${ToolDefaults['shape']['variant']}`,
) => string;

/** What a tool shows of the last use. */
interface LastChoices {
  readonly note: Pick<ToolDefaults['note'], 'color' | 'format'>;
  readonly text: Pick<ToolDefaults['text'], 'color'>;
  readonly shape: Pick<ToolDefaults['shape'], 'variant' | 'fill' | 'stroke'>;
}

const colorOf = (token: string) => `var(--zk-color-${token})`;

/** Colours of the icons on the tools, so that they look like the next object. */
export function nextLook({ note, text, shape }: LastChoices): {
  note: { backgroundColor: string };
  text: { stroke: string };
  shape: { fill: string; stroke: string };
} {
  const [fill, stroke] = [fillToken(shape.fill), strokeToken(shape.stroke)];
  // A shape without fill and line would leave the button empty.
  const noLine = fill === null ? 'currentcolor' : 'none';
  return {
    note: { backgroundColor: colorOf(`note-${note.color}`) },
    text: { stroke: colorOf(inkToken(text.color)) },
    shape: {
      fill: fill === null ? 'none' : colorOf(fill),
      stroke: stroke === null ? noLine : colorOf(stroke),
    },
  };
}

/** The same in words, because a colour alone says nothing to a screen reader. */
export function nextWords(
  { note, text, shape }: LastChoices,
  translate: Translate,
): { note: string; text: string; shape: string } {
  return {
    note: [translate(`color.${note.color}`), translate(`note.${note.format}`)].join(', '),
    text: translate(`color.${text.color}`),
    shape: [translate(`variant.${shape.variant}`), translate(`color.${shape.fill}`)].join(', '),
  };
}
