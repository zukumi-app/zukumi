import type { RichText } from '@zukumi/model';
import { attributesOfMarks, attributesOfParagraph, type TextAttributes } from '@zukumi/model/text';

/** Characters in a row that look the same. A line break carries the list and the direction of the
 * line it begins. */
export interface Run {
  readonly characters: string;
  readonly look: TextAttributes;
}

/** `null` takes something away. */
export type ChangedLook = { [Name in keyof TextAttributes]?: TextAttributes[Name] | null };

export interface LookChange {
  /** Place in the text. The break ahead of the first line, which only carries what belongs to it, is at -1. */
  readonly at: number;
  readonly length: number;
  readonly changed: ChangedLook;
}

/** All characters, beginning with the break ahead of the first line. */
export function runsOf({ content }: RichText): Run[] {
  return content.flatMap(({ content: nodes = [], ...paragraph }) => [
    { characters: '\n', look: attributesOfParagraph(paragraph) },
    ...nodes.map(({ text, marks }) => ({ characters: text, look: attributesOfMarks(marks) })),
  ]);
}

/** The runs of some characters, counted like `LookChange.at`. */
export function runsBetween(runs: readonly Run[], from: number, to: number): Run[] {
  let start = -1;
  return runs.flatMap(({ characters, look }) => {
    const part = characters.slice(Math.max(0, from - start), Math.max(0, to - start));
    start += characters.length;
    return part === '' ? [] : [{ characters: part, look }];
  });
}

/** What makes the same characters look like the others. */
export function looksBetween(before: readonly Run[], after: readonly Run[]): LookChange[] {
  const changes: LookChange[] = [];
  let at = -1;
  let start = -1;
  const rest = before.values();
  let current = rest.next().value;
  for (const { characters, look } of after) {
    const end = at + characters.length;
    while (at < end && current !== undefined) {
      const until = Math.min(end, start + current.characters.length);
      const changed = changedLook(current.look, look);
      if (Object.keys(changed).length > 0) changes.push({ at, length: until - at, changed });
      at = until;
      if (at < start + current.characters.length) break;
      start = at;
      current = rest.next().value;
    }
  }
  return changes;
}

function changedLook(before: TextAttributes, after: TextAttributes): ChangedLook {
  const ended = Object.keys(before).filter((name) => !(name in after));
  const known = new Map<string, unknown>(Object.entries(before));
  const added = Object.entries(after).filter(([name, value]) => known.get(name) !== value);
  return Object.fromEntries([...ended.map((name) => [name, null] as const), ...added]);
}
