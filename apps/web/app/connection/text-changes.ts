import {
  emptyTextField,
  textOf,
  type DocumentView,
  type Operation,
  type OwnText,
  type TextChange,
} from '@zukumi/model';
import type { TextTools } from './session-contract';

/**
 * Turns what texts shall say into operations. New objects bring their texts back by themselves, of
 * all others undo has to know what they said before.
 */
export function textChanges(
  texts: readonly OwnText[],
  view: Pick<DocumentView, 'get'>,
  { contentUpdate }: Pick<TextTools, 'contentUpdate'>,
): { readonly operations: Operation[]; readonly contents: TextChange[] } {
  const contents: TextChange[] = [];
  const operations = texts.map(({ object: id, field, content }): Operation => {
    const object = view.get(id);
    const text = (object === undefined ? undefined : textOf(object, field)) ?? emptyTextField(id);
    if (object !== undefined) {
      contents.push({ object: id, field, before: text.content, after: content });
    }
    const update = contentUpdate(text, content);
    return { op: 'text', object: id, field, generation: text.generation, update };
  });
  return { operations, contents };
}
