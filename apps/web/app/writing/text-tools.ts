import { isOneLine, isReadText, type BoardObject } from '@zukumi/model';
import type { TextCommand } from './text-commands';

/** What people can change about a text besides its words. */
export const textTools = ['switches', 'color', 'size', 'link', 'list'] as const;
/** Where signs have a meaning, new looks only come from them. */
const readTools = ['form'] as const;
export type TextTool = (typeof textTools | typeof readTools)[number];

/** All words of a title have one size, because its frame leaves no room for larger ones. */
const titleTools: readonly TextTool[] = ['switches', 'color', 'link'];

export function toolsFor(object: BoardObject, field: string): readonly TextTool[] {
  if (isReadText(object)) return readTools;
  return isOneLine(object.kind, field) ? titleTools : textTools;
}

/** `null` for what every text offers. */
const toolByCommand: Readonly<Record<TextCommand['type'], TextTool | null>> = {
  ...{ bold: 'switches', italic: 'switches', underline: 'switches', strike: 'switches' },
  ...{ color: 'color', share: 'size', step: 'size', link: 'link', direction: null },
  ...{ list: 'list', indent: 'list', outdent: 'list', tick: 'list' },
};

export function toolOf({ type }: TextCommand): TextTool | null {
  return toolByCommand[type];
}
