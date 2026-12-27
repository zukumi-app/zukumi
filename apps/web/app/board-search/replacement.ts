import {
  isAllowedChange,
  limits,
  plainText,
  propsOf,
  textOf,
  type BoardObject,
  type DocumentView,
  type Operation,
  type OwnText,
  type RichText,
  type SearchHit,
  type SearchPlace,
  type TextChange,
  type TextField,
} from '@zukumi/model';

export type ReplaceRanges = (
  field: TextField,
  places: readonly SearchPlace[],
  replacement: string,
) => { readonly update: string; readonly after: RichText };

export interface Replacement {
  readonly operations: readonly Operation[];
  /** Full contents of the changed texts, so that they survive a rejection. */
  readonly texts: readonly OwnText[];
  /** For undo. */
  readonly contents: readonly TextChange[];
  /** Hits that got the new text. */
  readonly replaced: number;
}

/**
 * Puts another text in the place of the hits. A text that would become too long, or a property that
 * would no longer be valid, stays as it is.
 */
export function replaceHits(
  hits: readonly SearchHit[],
  replacement: string,
  { view, replaceRanges }: { view: Pick<DocumentView, 'get'>; replaceRanges: ReplaceRanges },
): Replacement {
  const operations: Operation[] = [];
  const texts: OwnText[] = [];
  const contents: TextChange[] = [];
  let replaced = 0;
  const found = hits.flatMap(({ object, place }) => (place === null ? [] : [{ object, place }]));
  for (const [id, inObject] of Map.groupBy(found, (hit) => hit.object)) {
    const object = view.get(id);
    if (object === undefined) continue;
    const places = inObject.map(({ place }) => place);
    for (const [field, own] of Map.groupBy(places, (place) => place.field)) {
      const text = textOf(object, field);
      if (text === undefined) {
        const operation = changedProperty(object, field, own, replacement);
        if (operation === null) continue;
        operations.push(operation);
      } else {
        const { update, after } = replaceRanges(text, own, replacement);
        if (plainText(after).length > limits.textCharacters) continue;
        const { generation, content: before } = text;
        operations.push({ op: 'text', object: id, field, generation, update });
        texts.push({ object: id, field, content: after });
        contents.push({ object: id, field, before, after });
      }
      replaced += own.length;
    }
  }
  return { operations, texts, contents, replaced };
}

function changedProperty(
  object: BoardObject,
  name: string,
  places: readonly SearchPlace[],
  replacement: string,
): Operation | null {
  const value = propsOf(object)[name];
  if (typeof value !== 'string') return null;
  const changed = places
    .toSorted((a, b) => b.start - a.start)
    .reduce((text, { start, end }) => text.slice(0, start) + replacement + text.slice(end), value);
  const props = { [name]: changed };
  return isAllowedChange(object, props) ? { op: 'set', object: object.id, props } : null;
}
