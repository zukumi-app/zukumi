import { emptyTextField, type Id, type Operation, type RichText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import type { BoardSession } from '../board-session';
import { newId, noteProps } from '../test-support';

export function createNote(session: BoardSession, x = 0): Id {
  const object = newId();
  session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps({ x }) }],
  });
  return object;
}

export function move(session: BoardSession, object: Id, x: number): void {
  session.perform({ operations: [{ op: 'set', object, props: { x } }] });
}

export const contentOf = (text: string): RichText => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** Replaces the whole text of a note. */
export function write(session: BoardSession, object: Id, text: string): void {
  const content = contentOf(text);
  const field = session.view.get(object)?.texts['text'] ?? emptyTextField(object);
  const operation: Operation = {
    op: 'text',
    object,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(content, field),
  };
  session.perform({ operations: [operation], texts: [{ object, field: 'text', content }] });
}

export const xOf = (session: BoardSession, object: Id): unknown =>
  session.view.get(object)?.props.x;
