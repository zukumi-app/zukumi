import {
  createdObject,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type RichText,
} from '@zukumi/model';
import { withSentProps } from '../src/assembled.ts';

/** A document without server, history or merging, just enough to try the engine. */
export class LocalDocument implements DocumentView {
  readonly #objects = new Map<Id, BoardObject>();

  constructor(objects: Iterable<BoardObject> = []) {
    for (const object of objects) this.#objects.set(object.id, object);
  }

  get size(): number {
    return this.#objects.size;
  }

  get(id: Id): BoardObject | undefined {
    return this.#objects.get(id);
  }

  ids(): Iterable<Id> {
    return this.#objects.keys();
  }

  put(object: BoardObject): void {
    this.#objects.set(object.id, object);
  }

  /** Returns the changed objects. */
  apply(operations: readonly Operation[]): Set<Id> {
    for (const operation of operations) {
      const known = this.#objects.get(operation.object);
      if (operation.op === 'create') {
        this.put(createdObject(operation));
      } else if (operation.op === 'delete') {
        this.#objects.delete(operation.object);
      } else if (operation.op === 'set' && known !== undefined) {
        this.put(withSentProps(known, operation.props));
      }
    }
    return new Set(operations.map(({ object }) => object));
  }

  write(id: Id, field: string, content: RichText): void {
    const object = this.#objects.get(id);
    const text = object?.texts[field];
    if (object === undefined || text === undefined) return;
    this.put({ ...object, texts: { ...object.texts, [field]: { ...text, content } } });
  }
}

export function richText(text: string): RichText {
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) =>
        line === ''
          ? { type: 'paragraph' }
          : { type: 'paragraph', content: [{ type: 'text', text: line }] },
      ),
  };
}
