import { isAssignable } from './assignable.ts';
import { type Base64, type Id } from './base.ts';
import { type DocumentView } from './client/index.ts';
import { type TextChange } from './history.ts';
import { labelsOf } from './kinds/card.ts';
import { captionsOf } from './captions.ts';
import { captionProperty } from './kinds/connector.ts';
import { cellField, columnsOf, rowsOf } from './kinds/table.ts';
import { withProps } from './object-changes.ts';
import { type BoardObject } from './objects.ts';
import { type Operation } from './operations.ts';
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
    const { id, props } = object;
    const personal = { ...personalProps(object), ...furtherCaptions(object) };
    const titles = titlesOf(object);
    // The other texts go with their entries, and undo knows them from there.
    const { texts: left } = withProps(object, personal);
    const texts = Object.entries(left).filter(
      ([field, { content }]) => plainText(content) !== '' && !titles.has(field),
    );
    const isReactedTo = object.kind === 'note' && hasReactions(id);
    if (Object.keys(personal).length === 0 && texts.length === 0 && !isReactedTo) continue;
    const isText = object.kind === 'text';
    if (props.locked || props.protected || (isText && tied.has(id))) {
      clearing.kept.push(id);
      continue;
    }
    clearing.cleared.push(id);
    if (isText) {
      clearing.emptied.push(id);
      continue;
    }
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
  return clearing;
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

/** Names of the texts that say what belongs where. */
function titlesOf({ kind, props, texts }: BoardObject): ReadonlySet<string> {
  switch (kind) {
    case 'frame':
    case 'kanban':
    case 'lanes':
      return new Set(Object.keys(texts));
    case 'table': {
      const [header] = props.header ? rowsOf(props) : [];
      if (header === undefined) return new Set();
      return new Set(columnsOf(props).map((column) => cellField(header.id, column.id)));
    }
    default:
      return new Set();
  }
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
