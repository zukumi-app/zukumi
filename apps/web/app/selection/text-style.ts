import type { AnyInk, BoardObject, Mark, RichText } from '@zukumi/model';
import type { Switch } from '../writing/text-commands';

/** Without the editor, which nobody needs to look at a selection. */
export const switches = [
  'bold',
  'italic',
  'underline',
  'strike',
] as const satisfies readonly Switch[];

/** What several pieces of text have in common. */
export interface WordLook {
  /** `mixed` if only some of them have it. */
  readonly switches: Readonly<Record<Switch, boolean | 'mixed'>>;
  /** `undefined` for several, `null` for the usual one. */
  readonly color: AnyInk | null | undefined;
}

/** The same with a size, where that belongs to the place and not to the words. */
export interface TextStyle extends WordLook {
  readonly fontSize: number | null | undefined;
}

export type WordLookChange =
  | { readonly type: 'switch'; readonly name: Switch; readonly isOn: boolean }
  /** `null` goes back to the usual colour. */
  | { readonly type: 'color'; readonly color: AnyInk | null };

export type TextStyleChange =
  WordLookChange | { readonly type: 'size'; readonly fontSize: number | null };

type Marks = readonly { readonly type: string }[];

/** Which of them are on, from the marks of every piece of text. */
export function switchesIn(pieces: readonly Marks[]): WordLook['switches'] {
  return eachSwitch((name) => pieces.map((marks) => marks.some(({ type }) => type === name)));
}

/** What several looks have in common. */
export function togetherIn(looks: readonly WordLook['switches'][]): WordLook['switches'] {
  return eachSwitch((name) => looks.map((look) => look[name]));
}

function eachSwitch(
  statesOf: (name: Switch) => readonly (boolean | 'mixed')[],
): WordLook['switches'] {
  const stateOf = (name: Switch): boolean | 'mixed' => {
    const states = statesOf(name);
    if (states.length === 0) return false;
    return common(states) ?? 'mixed';
  };
  return {
    bold: stateOf('bold'),
    italic: stateOf('italic'),
    underline: stateOf('underline'),
    strike: stateOf('strike'),
  };
}

/** Those that at least some of the words have. */
export function switchesInUse(look: WordLook): Switch[] {
  return switches.filter((name) => look.switches[name] !== false);
}

export function colorIn(marks: readonly Mark[]): AnyInk | null {
  return marks.find((each) => each.type === 'color')?.attrs.color ?? null;
}

/** Size of the words as a share of the usual one. */
export function shareIn(marks: readonly Mark[]): number | null {
  return marks.find((each) => each.type === 'size')?.attrs.share ?? null;
}

/** The marks of every piece of text in an object. */
export function marksIn({ texts }: BoardObject): (readonly Mark[])[] {
  return Object.values(texts).flatMap(({ content }) => marksOf(content));
}

export function marksOf({ content }: RichText): (readonly Mark[])[] {
  return content.flatMap(({ content: nodes = [] }) => nodes.map(({ marks = [] }) => marks));
}

/** `undefined` for several. */
export function common<Value>(values: readonly Value[]): Value | undefined {
  const [first] = values;
  return values.every((value) => value === first) ? first : undefined;
}

/** Look of characters as the text keeps it. */
export function attributesOf(change: WordLookChange): Record<string, true | AnyInk | null> {
  if (change.type === 'color') return { color: change.color };
  return { [change.name]: change.isOn ? true : null };
}
