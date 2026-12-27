import type {
  BoardObject,
  DocumentView,
  Id,
  Operation,
  OwnText,
  Point,
  QueuedTransaction,
  RichText,
  TextField,
} from '@zukumi/model';
import { emptyTextField, kinds, orderBetween, textOf } from '@zukumi/model';

export interface AdoptionOptions {
  readonly view: DocumentView;
  /** Ids that earlier adopted objects have received instead of their old ones. */
  readonly renamed: Map<Id, Id>;
  /** Where a note goes that replaces a missing object. */
  readonly place: Point;
  newId(): Id;
  textUpdate(content: RichText, field: TextField): string;
}

/**
 * Turns an old waiting change into one for the board of today: values apply without conditions and
 * the full text takes the place of old text updates. Text without its place becomes a note.
 */
export function adopt(
  { transaction, texts }: QueuedTransaction,
  options: AdoptionOptions,
): { operations: Operation[]; texts: OwnText[] } {
  const { view, renamed, newId } = options;
  const operations: Operation[] = [];
  const adoptedTexts: OwnText[] = [];
  const created = new Set<Id>();
  const current = (id: Id): Id => renamed.get(id) ?? id;
  const exists = (id: Id): boolean => created.has(id) || view.get(id) !== undefined;

  for (const operation of transaction.operations) {
    if (operation.op === 'text') continue;
    if (operation.op === 'create') {
      // The server never accepts an id twice, not even after the object is gone.
      const object = newId();
      renamed.set(operation.object, object);
      created.add(object);
      operations.push({ ...operation, object });
      continue;
    }
    const object = current(operation.object);
    if (operation.op === 'restore') {
      if (!exists(object)) operations.push({ op: 'restore', object });
    } else if (exists(object)) {
      operations.push(unconditional(operation, object));
    }
  }

  for (const { object: former, field: formerField, content } of texts) {
    let object = current(former);
    let field = formerField;
    const target = view.get(object);
    const existing = target === undefined ? undefined : textOf(target, field);
    if (existing === undefined && !created.has(object)) {
      object = newId();
      field = 'text';
      // Only the main text of a missing object stands for the object. A single cell never does.
      if (target === undefined && formerField === 'text') {
        renamed.set(former, object);
        created.add(object);
      }
      operations.push(newNote(object, options.place, view));
    }
    const text = existing ?? emptyTextField(object);
    const update = options.textUpdate(content, text);
    operations.push({ op: 'text', object, field, generation: text.generation, update });
    adoptedTexts.push({ object, field, content });
  }
  return { operations, texts: adoptedTexts };
}

type ConditionalOperation = Extract<Operation, { op: 'set' | 'delete' | 'convert' }>;

function unconditional(operation: ConditionalOperation, object: Id): Operation {
  switch (operation.op) {
    case 'set':
      return { op: 'set', object, props: operation.props };
    case 'delete':
      return {
        op: 'delete',
        object,
        ...(operation.onlyIfBlank === true && { onlyIfBlank: true }),
      };
    case 'convert':
      return { op: 'convert', object, kind: operation.kind };
  }
}

/** An empty note with the usual look on top of everything else. */
export function newNote(object: Id, { x, y }: Point, view: DocumentView): Operation {
  const { author: _author, ...defaults } = kinds.note.defaults();
  const props = { ...defaults, x, y, order: orderBetween(highestOrder(view), null) };
  return { op: 'create', object, kind: 'note', props };
}

/** Key of the topmost object, `null` on an empty board. */
export function highestOrder(view: DocumentView): string | null {
  let highest: string | null = null;
  for (const id of view.ids()) {
    const order = (view.get(id) as BoardObject).props.order;
    if (highest === null || order > highest) highest = order;
  }
  return highest;
}
