import { inTurns } from '@zukumi/engine/turns';
import {
  isAllowedChange,
  limits,
  plainText,
  propsOf,
  textOf,
  type BoardObject,
  type DocumentView,
  type Id,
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

/** One text or property with all of its hits. */
interface Change {
  readonly object: Id;
  readonly field: string;
  /** As it was when the change was worked out. */
  readonly from: unknown;
  readonly operation: Operation;
  /** Null for a property. */
  readonly content: TextChange | null;
  readonly replaced: number;
}

interface ReplacingTools {
  readonly view: Pick<DocumentView, 'get'>;
  readonly replaceRanges: ReplaceRanges;
}

/**
 * Puts another text in the place of the hits while the board goes on. A text that would become too
 * long, or a property that would no longer be valid, stays as it is. So does what somebody else changes
 * meanwhile, because its hits are no longer where they were.
 */
export async function replaceHits(
  hits: readonly SearchHit[],
  replacement: string,
  tools: ReplacingTools,
): Promise<Replacement> {
  // Kept before the first pause, because the hits belong to these texts and to no later ones.
  const searched = new Map(hits.map(({ object }) => [object, tools.view.get(object)]));
  const worked = await inTurns(changeSteps(hits, replacement, { ...tools, view: searched }));
  const changes = worked.filter(({ object: id, field, from }) => {
    const object = tools.view.get(id);
    return object !== undefined && valueOf(object, field) === from;
  });
  const contents = changes.flatMap(({ content }) => content ?? []);
  return {
    operations: changes.map(({ operation }) => operation),
    texts: contents.map(({ object, field, after }) => ({ object, field, content: after })),
    contents,
    replaced: changes.reduce((sum, change) => sum + change.replaced, 0),
  };
}

function* changeSteps(
  hits: readonly SearchHit[],
  replacement: string,
  { view, replaceRanges }: ReplacingTools,
): Generator<undefined, Change[]> {
  const changes: Change[] = [];
  const found = hits.flatMap(({ object, place }) => (place === null ? [] : [{ object, place }]));
  for (const [id, inObject] of Map.groupBy(found, (hit) => hit.object)) {
    const object = view.get(id);
    const fields = Map.groupBy(
      inObject.map(({ place }) => place),
      ({ field }) => field,
    );
    if (object !== undefined) {
      const changed = { object, replacement, replaceRanges };
      changes.push(
        ...[...fields].flatMap(([field, places]) => changeOf(changed, field, places) ?? []),
      );
    }
    yield;
  }
  return changes;
}

interface ChangedObject extends Pick<ReplacingTools, 'replaceRanges'> {
  readonly object: BoardObject;
  readonly replacement: string;
}

/** Null for what has to stay as it is. */
function changeOf(
  { object, replacement, replaceRanges }: ChangedObject,
  field: string,
  hits: readonly SearchPlace[],
): Change | null {
  const { id } = object;
  const common = { object: id, field, from: valueOf(object, field), replaced: hits.length };
  const text = textOf(object, field);
  if (text === undefined) {
    const operation = changedProperty(object, field, hits, replacement);
    return operation === null ? null : { ...common, operation, content: null };
  }
  const { update, after } = replaceRanges(text, hits, replacement);
  if (plainText(after).length > limits.textCharacters) return null;
  const { generation, content: before } = text;
  return {
    ...common,
    operation: { op: 'text', object: id, field, generation, update },
    content: { object: id, field, before, after },
  };
}

/** Texts are replaced as a whole when they change, so the same one is still as it was. */
function valueOf(object: BoardObject, field: string): unknown {
  return object.texts[field] ?? propsOf(object)[field];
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
