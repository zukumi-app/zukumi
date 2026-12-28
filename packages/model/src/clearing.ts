import { isAssignable } from './assignable.ts';
import type { Base64, Id } from './base.ts';
import type { DocumentView } from './client/index.ts';
import type { TextChange } from './history.ts';
import { labelsOf } from './kinds/card.ts';
import { captionsOf } from './captions.ts';
import { captionProperty } from './kinds/connector.ts';
import { cellField, columnsOf, rowsOf } from './kinds/table.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText, type RichText, type TextField } from './rich-text.ts';

export interface Clearing {
  /** Objects that lose something. */
  readonly cleared: Id[];
  /**
   * Locked or protected ones that would lose something, but stay as they are, and texts that hold
   * the end of one.
   */
  readonly kept: Id[];
  readonly operations: Operation[];
  /** For undo. */
  readonly contents: TextChange[];
  /** Of these nothing would be left to see, so they have to go as a whole. */
  readonly emptied: Id[];
  /** Notes whose reactions have to be cleared as well. They are no part of the document. */
  readonly reactions: Id[];
}

interface ClearingOptions {
  /** What something locked or protected is tied to. Without it, that would have to change as well. */
  readonly tied: ReadonlySet<Id>;
  readonly hasReactions: (note: Id) => boolean;
  /** Comes with the text format, which is not always loaded. */
  readonly contentUpdate: (field: TextField, content: RichText) => Base64;
}

/**
 * Empties objects for the next group: texts, labels, reactions and who is responsible. Titles stay,
 * because the next group works within them.
 */
export function clearContents(
  objects: readonly BoardObject[],
  { tied, hasReactions, contentUpdate }: ClearingOptions,
): Clearing {
  const clearing: Clearing = {
    cleared: [],
    kept: [],
    operations: [],
    contents: [],
    emptied: [],
    reactions: [],
  };
  for (const object of objects) {
    const contents = contentsOf(object, hasReactions);
    if (contents === null) continue;
    if (staysAsItIs(object, tied)) {
      clearing.kept.push(object.id);
      continue;
    }
    clearing.cleared.push(object.id);
    if (object.kind === 'text') clearing.emptied.push(object.id);
    else clearObject(clearing, object.id, contents, contentUpdate);
  }
  return clearing;
}

interface Contents {
  readonly personal: Record<string, null>;
  readonly texts: [field: string, text: TextField][];
  readonly isReactedTo: boolean;
}

/** What the object would lose, `null` if there is nothing. */
function contentsOf(
  object: BoardObject,
  hasReactions: ClearingOptions['hasReactions'],
): Contents | null {
  const personal = { ...personalProps(object), ...furtherCaptions(object) };
  const titles = titlesOf(object);
  // The other texts go with their entries, and undo knows them from there.
  const { texts: left } = withProps(object, personal);
  const texts = Object.entries(left).filter(
    ([field, { content }]) => plainText(content) !== '' && !titles.has(field),
  );
  const isReactedTo = object.kind === 'note' && hasReactions(object.id);
  const isEmpty = Object.keys(personal).length === 0 && texts.length === 0 && !isReactedTo;
  return isEmpty ? null : { personal, texts, isReactedTo };
}

function staysAsItIs({ id, kind, props }: BoardObject, tied: ReadonlySet<Id>): boolean {
  return props.locked || props.protected || (kind === 'text' && tied.has(id));
}

function clearObject(
  clearing: Clearing,
  id: Id,
  { personal, texts, isReactedTo }: Contents,
  contentUpdate: ClearingOptions['contentUpdate'],
): void {
  if (isReactedTo) clearing.reactions.push(id);
  if (Object.keys(personal).length > 0) {
    clearing.operations.push({ op: 'set', object: id, props: personal });
  }
  for (const [field, text] of texts) {
    const { content: before, generation } = text;
    const { content: after } = emptyTextField(id);
    const update = contentUpdate(text, after);
    clearing.operations.push({ op: 'text', object: id, field, generation, update });
    clearing.contents.push({ object: id, field, before, after });
  }
}

/** Objects at the ends of connectors that are locked or protected. */
export function tiedToFixed(objects: DocumentView): Set<Id> {
  const tied = new Set<Id>();
  for (const id of objects.ids()) {
    const object = objects.get(id);
    if (object?.kind !== 'connector' || !(object.props.locked || object.props.protected)) continue;
    for (const { object: target } of [object.props.start, object.props.end]) {
      if (target !== null) tied.add(target);
    }
  }
  return tied;
}

const titledKinds: ReadonlySet<string> = new Set(['frame', 'kanban', 'lanes']);

/** Names of the texts that say what belongs where. */
function titlesOf({ kind, props, texts }: BoardObject): ReadonlySet<string> {
  if (titledKinds.has(kind)) return new Set(Object.keys(texts));
  if (kind !== 'table') return new Set();
  const [header] = props.header ? rowsOf(props) : [];
  if (header === undefined) return new Set();
  return new Set(columnsOf(props).map((column) => cellField(header.id, column.id)));
}

/** Without its place, a text on a connector is gone. The first one always has a place. */
function furtherCaptions(object: BoardObject): Record<string, null> {
  if (object.kind !== 'connector') return {};
  return Object.fromEntries(
    captionsOf(object).flatMap(({ field }) => {
      const property = captionProperty(field);
      return property === null || property === 'textPlace' ? [] : [[property, null] as const];
    }),
  );
}

function personalProps(object: BoardObject): Record<string, null> {
  if (!isAssignable(object)) return {};
  const { kind, props } = object;
  const labels = kind === 'shape' ? [] : labelsOf(props);
  return {
    ...Object.fromEntries(labels.map(({ id }) => [`labels/${id}`, null] as const)),
    ...(props.assignee !== null && { assignee: null }),
  };
}
