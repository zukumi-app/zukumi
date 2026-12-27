import { randomUUID } from 'node:crypto';
import { setImmediate as letOthersWork } from 'node:timers/promises';
import type { BoardObject, BoardState, Id, NewText, TextField } from '@zukumi/model';
import { newTextField } from '@zukumi/model/text';

const atOnce = 100;

/**
 * New texts for the objects of a version. Those that differ from the board are prepared in portions,
 * because nobody else can write while the version is brought back.
 */
export async function preparedTexts(
  { objects: current }: BoardState,
  version: readonly BoardObject[],
): Promise<NewText> {
  const known = new Map<string, TextField>();
  const newText: NewText = (object, field, content) => {
    const key = keyOf(object, field);
    const text = known.get(key) ?? newTextField(randomUUID(), content);
    known.set(key, text);
    return text;
  };
  let isDue = 0;
  for (const { id, texts } of version) {
    for (const [field, { content }] of Object.entries(texts)) {
      const now = current.get(id)?.texts[field]?.content;
      if (now !== undefined && JSON.stringify(now) === JSON.stringify(content)) continue;
      newText(id, field, content);
      isDue += 1;
      if (isDue % atOnce === 0) await letOthersWork();
    }
  }
  return newText;
}

function keyOf(object: Id, field: string): string {
  return `${object}/${field}`;
}
