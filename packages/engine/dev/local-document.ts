import {
  emptyTextField,
  kinds,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type RichText,
} from '@zukumi/model';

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
        this.put(created(operation));
      } else if (operation.op === 'delete') {
        this.#objects.delete(operation.object);
      } else if (operation.op === 'set' && known !== undefined) {
        this.put({ ...known, props: { ...known.props, ...operation.props } } as BoardObject);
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

function created({ object: id, kind, props }: Extract<Operation, { op: 'create' }>): BoardObject {
  return {
    id,
    kind,
    props: kind === 'note' ? { ...props, author: null } : props,
    texts: Object.fromEntries(kinds[kind].textFields.map((field) => [field, emptyTextField(id)])),
    createdSeq: 0,
    changedSeqs: {},
  } as BoardObject;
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
