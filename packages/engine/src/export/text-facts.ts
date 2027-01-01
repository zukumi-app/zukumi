import type { FlatCanvas } from '../render/pencil.ts';
import {
  type BrowserMeasure,
  createMeasure,
  type LayoutHabits,
  type TextLayout,
  type TextLine,
  type TextMeasure,
} from '../text/index.ts';
import { contextOf } from './canvas-painter.ts';
import type { Drawing } from './drawing.ts';

/** What only a document can say about the texts of some drawings. */
export interface TextFacts {
  readonly habits: LayoutHabits;
  /** Distance of the baseline from the top of its line, by the font and the size of both. */
  readonly baselines: ReadonlyMap<string, number>;
}

export function textFactsOf(
  measure: Pick<BrowserMeasure, 'baseline' | 'habits'>,
  drawings: readonly Pick<Drawing, 'groups'>[],
): TextFacts {
  const items = drawings.flatMap(({ groups }) => groups.flatMap((group) => group.items));
  const baselines = new Map<string, number>();
  for (const item of items) {
    if (item.type !== 'text') continue;
    const { face } = item.text.layout;
    for (const line of linesAndUsual(item.text.layout)) {
      baselines.set(keyOf(line, face), measure.baseline(line.fontSize, line.height, face));
    }
  }
  return { habits: measure.habits, baselines };
}

/** Measures where there is no document. The board font has to be there. */
export function measureWith(
  document: { readonly createElement: (name: 'canvas') => FlatCanvas },
  { habits, baselines }: TextFacts,
): TextMeasure {
  const context = contextOf(document.createElement('canvas'));
  return createMeasure(context, habits, (fontSize, lineHeight, face) => {
    const baseline = baselines.get(keyOf({ fontSize, height: lineHeight }, face));
    if (baseline === undefined) throw new Error('Nobody has measured this size of text.');
    return baseline;
  });
}

type Line = Pick<TextLine, 'fontSize' | 'height'>;

/** Also a line without larger characters, which a part of a text can be. */
function linesAndUsual({ fontSize, lineHeight, lines }: TextLayout): Line[] {
  return [{ fontSize, height: lineHeight }, ...lines];
}

function keyOf({ fontSize, height }: Line, face: TextLayout['face'] = 'regular'): string {
  return `${face} ${String(fontSize)} ${String(height)}`;
}
