import { isAssignable, removedAssignees } from './assignable.ts';
import type { Base64, Id } from './base.ts';
import type { TextChange } from './history.ts';
import { labelsOf } from './kinds/card.ts';
import { cellField, columnsOf, rowsOf } from './kinds/table.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText, type RichText, type TextField } from './rich-text.ts';
import { isSameValue } from './values.ts';

export interface Clearing {
  /** Objects that lose something. */
  readonly cleared: Id[];
  /** Locked or protected ones that would lose something, but stay as they are. */
  readonly kept: Id[];
  readonly operations: Operation[];
  /** For undo. */
  readonly contents: TextChange[];
  /** Notes whose reactions have to be cleared as well. They are no part of the document. */
  readonly reactions: Id[];
  /** What the properties were, by object and name. */
  readonly propsBefore: Map<string, unknown>;
}

interface ClearingOptions {
  readonly hasReactions: (note: Id) => boolean;
  /** Comes with the text format, which is not always loaded. */
  readonly contentUpdate: (field: TextField, content: RichText) => Base64;
}

/**
 * Empties objects for the next group: what people have written on notes, cards and in tables, labels,
 * reactions and who is responsible. All other texts stay, because the next group works within them.
 */
export function clearContents(
  objects: readonly BoardObject[],
  { hasReactions, contentUpdate }: ClearingOptions,
): Clearing {
  const clearing: Clearing = {
    cleared: [],
    kept: [],
    operations: [],
    contents: [],
    reactions: [],
    propsBefore: new Map(),
  };
  for (const object of objects) {
    const contents = contentsOf(object, hasReactions);
    if (contents === null) continue;
    if (object.props.locked || object.props.protected) {
      clearing.kept.push(object.id);
      continue;
    }
    clearing.cleared.push(object.id);
    clearObject(clearing, object, contents, contentUpdate);
  }
  return clearing;
}

/** Without what others have written or added since the clearing was confirmed. */
export function onlyConfirmed(clearing: Clearing, confirmed: Clearing): Clearing {
  const texts = new Map(confirmed.contents.map((text) => [textKey(text), text.before]));
  const isSameProp = (key: string): boolean =>
    isSameValue(confirmed.propsBefore.get(key), clearing.propsBefore.get(key));
  const contents = clearing.contents.filter((text) =>
    isSameValue(texts.get(textKey(text)), text.before),
  );
  const unchanged = new Set(contents.map(textKey));
  const operations = clearing.operations.flatMap((each): Operation[] => {
    if (each.op === 'text') return unchanged.has(textKey(each)) ? [each] : [];
    if (each.op !== 'set') return [];
    const left = Object.entries(each.props).filter(([name]) =>
      isSameProp(`${each.object}/${name}`),
    );
    return left.length === 0 ? [] : [{ ...each, props: Object.fromEntries(left) }];
  });
  const reacted = new Set(confirmed.reactions);
  const reactions = clearing.reactions.filter((id) => reacted.has(id));
  const losing = new Set([...operations.map(({ object }) => object), ...reactions]);
  const counted = new Set([...confirmed.cleared, ...confirmed.kept]);
  return {
    cleared: clearing.cleared.filter((id) => losing.has(id)),
    kept: clearing.kept.filter((id) => counted.has(id)),
    operations,
    contents,
    reactions,
    propsBefore: clearing.propsBefore,
  };
}

const textKey = ({ object, field }: { object: Id; field: string }): string => `${object}/${field}`;

/** Whether a group leaves anything on such an object that can be cleared. */
export function isClearable(object: BoardObject): boolean {
  return isFilledIn(object) || Object.keys(personalProps(object)).length > 0;
}

function isFilledIn({ kind }: BoardObject): boolean {
  return kind === 'note' || kind === 'card' || kind === 'table';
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
  const personal = personalProps(object);
  const texts = writtenTexts(object).filter(([, { content }]) => plainText(content) !== '');
  const isReactedTo = object.kind === 'note' && hasReactions(object.id);
  const isEmpty = Object.keys(personal).length === 0 && texts.length === 0 && !isReactedTo;
  return isEmpty ? null : { personal, texts, isReactedTo };
}

function clearObject(
  clearing: Clearing,
  { id, props }: BoardObject,
  { personal, texts, isReactedTo }: Contents,
  contentUpdate: ClearingOptions['contentUpdate'],
): void {
  if (isReactedTo) clearing.reactions.push(id);
  if (Object.keys(personal).length > 0) {
    clearing.operations.push({ op: 'set', object: id, props: personal });
    const before = new Map<string, unknown>(Object.entries(props));
    for (const name of Object.keys(personal)) {
      clearing.propsBefore.set(`${id}/${name}`, before.get(name));
    }
  }
  for (const [field, text] of texts) {
    const { content: before, generation } = text;
    const { content: after } = emptyTextField(id);
    const update = contentUpdate(text, after);
    clearing.operations.push({ op: 'text', object: id, field, generation, update });
    clearing.contents.push({ object: id, field, before, after });
  }
}

/** Texts a group fills in. Names of columns and everything written elsewhere say what belongs where. */
function writtenTexts({ kind, props, texts }: BoardObject): [field: string, text: TextField][] {
  const all = Object.entries(texts);
  if (kind === 'note' || kind === 'card') return all;
  if (kind !== 'table') return [];
  const [header] = props.header ? rowsOf(props) : [];
  if (header === undefined) return all;
  const names = new Set(columnsOf(props).map((column) => cellField(header.id, column.id)));
  return all.filter(([field]) => !names.has(field));
}

function personalProps(object: BoardObject): Record<string, null> {
  if (!isAssignable(object)) return {};
  const { kind, props } = object;
  const labels = kind === 'shape' ? [] : labelsOf(props);
  return {
    ...Object.fromEntries(labels.map(({ id }) => [`labels/${id}`, null] as const)),
    ...removedAssignees(object),
  };
}
