import type { TextLine } from '@zukumi/engine';
import type { RichText } from '@zukumi/model';

/** Text without any look, one paragraph for each line. */
export function plainContent(text: string): RichText {
  return {
    type: 'doc',
    content: text
      .replaceAll(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => ({
        type: 'paragraph',
        ...(line !== '' && { content: [{ type: 'text', text: line }] }),
      })),
  };
}

/** Half a pixel on each side is lost to rounding. */
const tolerance = 1;

/** On which side the canvas lines the text up, as far as its first line shows. */
export function alignmentOf(
  [line]: readonly TextLine[],
  width: number,
): 'start' | 'center' | 'end' {
  if (line === undefined || line.inset <= tolerance) return 'start';
  const rest = width - line.width - line.inset;
  if (Math.abs(rest - line.inset) <= 2 * tolerance) return 'center';
  return rest <= tolerance ? 'end' : 'start';
}
