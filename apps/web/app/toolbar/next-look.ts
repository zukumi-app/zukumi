import type { InkColor, PaperColor } from '@zukumi/model';
import { computed, type ComputedRef } from 'vue';
import { fillToken, inkToken, strokeToken } from '../selection/colors';
import { colorWord } from '../selection/color-word';
import { cssColor } from '../selection/free-color';
import {
  contour,
  contrastToBar,
  standsOut,
  useScheme,
  type Scheme,
} from '../selection/standing-out';
import type { ToolDefaults } from './templates';

type Translate = (
  key:
    | `color.${InkColor | PaperColor | 'none'}`
    | `note.${ToolDefaults['note']['format']}`
    | `variant.${ToolDefaults['shape']['variant']}`,
) => string;

/** What a tool shows of the last use. */
interface LastChoices {
  readonly note: Pick<ToolDefaults['note'], 'color' | 'format'>;
  readonly text: Pick<ToolDefaults['text'], 'color'>;
  readonly shape: Pick<ToolDefaults['shape'], 'variant' | 'fill' | 'stroke'>;
}

/**
 * Pale paper is known by its dark upper edge and its shadow, so only what is nearly as white as the
 * toolbar needs more. A dark toolbar swallows both.
 */
const leastForPaper = { light: 1.25, dark: 3 } as const;

/** Colours of the icons on the tools, so that they look like the next object and can always be seen. */
export function nextLook(
  { note, text, shape }: LastChoices,
  scheme: Scheme,
): Record<'note' | 'text' | 'shape', Readonly<Record<string, string>>> {
  const [paper, ink] = [`note-${note.color}`, inkToken(text.color)];
  const [fill, stroke] = [fillToken(shape.fill), strokeToken(shape.stroke)];
  // A shape without fill and line would leave the button empty.
  const isEmpty = fill === null && stroke === null;
  const noLine = isEmpty ? 'currentcolor' : 'none';
  const isSeen =
    isEmpty || [fill, stroke].some((token) => token !== null && standsOut(token, scheme));
  return {
    note: {
      backgroundColor: cssColor(paper),
      ...(contrastToBar(paper, scheme) >= leastForPaper[scheme]
        ? {}
        : { outline: '1px solid currentcolor' }),
    },
    text: { stroke: cssColor(ink), ...(standsOut(ink, scheme) ? {} : contour) },
    shape: {
      fill: fill === null ? 'none' : cssColor(fill),
      stroke: stroke === null ? noLine : cssColor(stroke),
      ...(isSeen ? {} : contour),
    },
  };
}

/** The same for as long as the toolbar shows, also when the colours of the page change. */
export function useNextLook(choices: () => LastChoices): ComputedRef<ReturnType<typeof nextLook>> {
  const scheme = useScheme();
  return computed(() => nextLook(choices(), scheme.value));
}

/** The same in words, because a colour alone says nothing to a screen reader. */
export function nextWords(
  { note, text, shape }: LastChoices,
  translate: Translate,
): { note: string; text: string; shape: string } {
  return {
    note: [colorWord(note.color, translate), translate(`note.${note.format}`)].join(', '),
    text: colorWord(text.color, translate),
    shape: [translate(`variant.${shape.variant}`), colorWord(shape.fill, translate)].join(', '),
  };
}
