import type {
  DocumentView,
  Id,
  SentOperation,
  OwnText,
  Point,
  QueuedTransaction,
  RichText,
  TextChange,
  TextField,
} from '@zukumi/model';
import { emptyTextField, textOf, tidiedCaption, tidiedText } from '@zukumi/model';
import { newNote } from './adoption';

export interface AdoptionOptions {
  readonly view: DocumentView;
  /** Ids that earlier adopted objects have received instead of their old ones. */
  readonly renamed: Map<Id, Id>;
  /** Where a note goes that replaces a missing object. */
  readonly place: Point;
  newId: () => Id;
  textUpdate: (content: RichText, field: TextField) => string;
}

export interface AdoptedChange {
  readonly operations: SentOperation[];
  readonly texts: OwnText[];
  /** Texts that were there before, for undo. */
  readonly contents: TextChange[];
}

/**
 * Turns an old waiting change into one for the board of today: values apply without conditions and
 * the full text takes the place of old text updates. Text without its place becomes a note.
 */
export function adopt(
  { transaction, texts }: QueuedTransaction,
  options: AdoptionOptions,
): AdoptedChange {
  const adoption = new Adoption(options);
  // First, because an operation may name an object that is only created after it. The server never
  // accepts an id twice, not even after the object is gone.
  for (const { op, object } of transaction.operations) {
    if (op === 'create') options.renamed.set(object, options.newId());
  }
  for (const former of transaction.operations) adoption.addOperation(former);
  for (const text of texts) adoption.addText(text);
  return adoption.change;
}

class Adoption {
  readonly change: AdoptedChange = { operations: [], texts: [], contents: [] };
  readonly #options: AdoptionOptions;
  readonly #created = new Set<Id>();

  constructor(options: AdoptionOptions) {
    this.#options = options;
  }

  addOperation(former: SentOperation): void {
    if (former.op === 'text') return;
    const { operations } = this.change;
    const operation = 'props' in former ? withCurrentIds(former, this.#options.renamed) : former;
    const object = this.#current(operation.object);
    const emptied = tidiedText(operation);
    if (operation.op === 'create') {
      this.#created.add(object);
      operations.push({ ...operation, object });
    } else if (operation.op === 'restore') {
      if (!this.#exists(object)) operations.push({ op: 'restore', object });
    } else if (emptied !== null) this.#tidyAnew(object, emptied);
    else if (this.#exists(object)) operations.push(unconditional(operation, object));
  }

  /** Others may have written there meanwhile. */
  #tidyAnew(object: Id, field: string): void {
    const line = this.#options.view.get(object);
    if (line?.kind === 'connector') this.change.operations.push(...tidiedCaption(line, field));
  }

  addText(former: OwnText): void {
    const { view, textUpdate } = this.#options;
    const { content } = former;
    const target = view.get(this.#current(former.object));
    const existing = target === undefined ? undefined : textOf(target, former.field);
    const { object, field } = this.#placeFor(former, existing !== undefined);
    const text = existing ?? emptyTextField(object);
    const update = textUpdate(content, text);
    const { operations, texts, contents } = this.change;
    operations.push({ op: 'text', object, field, generation: text.generation, update });
    texts.push({ object, field, content });
    if (existing !== undefined) {
      contents.push({ object, field, before: existing.content, after: content });
    }
  }

  /** A note of its own for a text whose place is gone. */
  #placeFor(
    { object: former, field }: OwnText,
    isThere: boolean,
  ): Pick<OwnText, 'object' | 'field'> {
    const { view, renamed, newId, place } = this.#options;
    const current = this.#current(former);
    if (isThere || this.#created.has(current)) return { object: current, field };
    const object = newId();
    // Only the main text of a missing object stands for the object. A single cell never does.
    if (view.get(current) === undefined && field === 'text') {
      renamed.set(former, object);
      this.#created.add(object);
    }
    this.change.operations.push(newNote(object, place, view));
    return { object, field: 'text' };
  }

  #current(id: Id): Id {
    return this.#options.renamed.get(id) ?? id;
  }

  #exists(id: Id): boolean {
    return this.#created.has(id) || this.#options.view.get(id) !== undefined;
  }
}

/** Properties name other objects too, such as the stack a note lies in or the ends of a connector. */
function withCurrentIds<T extends { readonly props: object }>(
  operation: T,
  renamed: ReadonlyMap<Id, Id>,
): T {
  const translate = (value: unknown): unknown => {
    if (typeof value === 'string') return renamed.get(value) ?? value;
    if (Array.isArray(value)) return value.map(translate);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, translate(each)]));
  };
  // Only ids change, so the properties keep their type.
  return { ...operation, props: translate(operation.props) };
}

type ConditionalOperation = Extract<SentOperation, { op: 'set' | 'delete' | 'convert' }>;

function unconditional(operation: ConditionalOperation, object: Id): SentOperation {
  switch (operation.op) {
    case 'set':
      return { op: 'set', object, props: operation.props };
    case 'delete':
      return {
        op: 'delete',
        object,
        ...(operation.onlyIfBlank === true && { onlyIfBlank: true }),
        ...(operation.unlessDiscussed === true && { unlessDiscussed: true }),
      };
    case 'convert':
      return { op: 'convert', object, kind: operation.kind };
  }
}
