import {
  columnsOf,
  isBlank,
  isReadText,
  isSameValue,
  placeOfCaption,
  rowsOf,
  styleOf,
  type AnyInk,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Style,
  type TextChange,
} from '@zukumi/model';
import type { CellPlace } from '@zukumi/model/tables';
import type { BoardSession } from '../connection/board-session';
import type { TextTools } from '../connection/session-contract';
import { styledCells, styleOf as styleOfCells } from '../kinds/table/cell-style';
import { isFixed } from './fixed';
import { sharedStyle, styleOperations } from './shared-style';
import {
  attributesOf,
  colorIn,
  common,
  marksIn,
  switchesIn,
  togetherIn,
  type WordLook,
  type WordLookChange,
} from './text-style';

/** What counts for a whole line leaves out texts on it that have a look of their own. */
export function withFollowingTexts(object: BoardObject): BoardObject {
  if (object.kind !== 'connector') return object;
  const following = Object.entries(object.texts).filter(
    ([field]) => placeOfCaption(object.props, field)?.ownLook !== true,
  );
  return { ...object, texts: Object.fromEntries(following) };
}

const isWritten = (object: BoardObject): boolean =>
  Object.values(object.texts).some(({ content }) => !isBlank(content));

/** Where signs have a meaning, the look of words only comes from them. */
const hasOwnLook = (object: BoardObject): boolean => isWritten(object) && !isReadText(object);

/** Whether the bar should offer the look of all words at once. */
export function hasWords(objects: readonly BoardObject[]): boolean {
  return objects.map(withFollowingTexts).some(hasOwnLook);
}

/** Whether nothing else in the bar already chooses the colour of their words. */
export function hasOpenColor(objects: readonly BoardObject[]): boolean {
  return !Object.hasOwn(sharedStyle(objects), 'ink');
}

/** What all words of the objects have in common. */
export function wholeLookOf(objects: readonly BoardObject[]): WordLook {
  const looks = objects.map(withFollowingTexts).filter(hasOwnLook).map(lookOfWords);
  return {
    color: common(looks.map(({ color }) => color)),
    switches: togetherIn(looks.map((look) => look.switches)),
  };
}

export function lookOfWords(object: BoardObject): WordLook {
  if (object.kind === 'table') return styleOfCells(object, cellsOf(object));
  const pieces = marksIn(object);
  const ink = usualInkOf(object);
  return {
    color: common(pieces.map((marks) => colorIn(marks) ?? ink)),
    switches: switchesIn(pieces),
  };
}

function usualInkOf(object: BoardObject): AnyInk | null {
  const { ink = 'ink' } = styleOf(object);
  return ink === 'ink' ? null : ink;
}

function cellsOf({ props }: ObjectOf<'table'>): CellPlace[] {
  const columns = columnsOf(props);
  return rowsOf(props).flatMap((row) =>
    columns.map((column) => ({ row: row.id, column: column.id })),
  );
}

export interface Styled {
  readonly operations: readonly Operation[];
  readonly texts: readonly OwnText[];
  /** For undo. */
  readonly contents: readonly TextChange[];
}

export type WithLook = TextTools['withLook'];

/** Gives all words of the objects one look, `null` for the usual colour. */
export function withWholeLook(
  objects: readonly BoardObject[],
  change: WordLookChange,
  withLook: WithLook,
): Styled {
  const meant = objects.map(withFollowingTexts).filter(hasOwnLook);
  return together(meant.map((object) => restyled(object, change, withLook)));
}

/** Gives the objects a look that counts for all of their words. The cells of a table keep their own. */
export function withWholeStyle(
  objects: readonly BoardObject[],
  style: Style,
  withLook: WithLook,
): Styled {
  return together(
    objects.map((object) =>
      object.kind === 'table'
        ? { operations: styleOperations([object], style), texts: [], contents: [] }
        : dressed(object, style, withLook),
    ),
  );
}

export function together(styled: readonly Styled[]): Styled {
  return {
    operations: styled.flatMap(({ operations }) => operations),
    texts: styled.flatMap(({ texts }) => texts),
    contents: styled.flatMap(({ contents }) => contents),
  };
}

function restyled(object: BoardObject, change: WordLookChange, withLook: WithLook): Styled {
  if (object.kind === 'table') return styledCells(object, cellsOf(object), change, withLook);
  if (change.type === 'switch' || !Object.hasOwn(styleOf(object), 'ink'))
    return withMarks(object, attributesOf(change), withLook);
  return dressed(object, { ink: change.color ?? 'ink' }, withLook);
}

/** The object keeps the look, so that words to come have it too, and single words lose their own. */
function dressed(object: BoardObject, style: Style, withLook: WithLook): Styled {
  const known = styleOf(object);
  const words = withMarks(
    object,
    {
      ...(style.ink !== undefined && known.ink !== undefined && { color: null }),
      ...(style.fontSize !== undefined && known.fontSize !== undefined && { size: null }),
    },
    withLook,
  );
  return { ...words, operations: [...styleOperations([object], style), ...words.operations] };
}

export function withMarks(
  object: BoardObject,
  look: Readonly<Record<string, unknown>>,
  withLook: WithLook,
): Styled {
  const changes = Object.entries(object.texts).flatMap(([field, text]) => {
    if (isBlank(text.content)) return [];
    const { update, after } = withLook(text, look);
    if (isSameValue(after, text.content)) return [];
    return [{ place: { object: object.id, field }, text, update, after }];
  });
  return {
    operations: changes.map(({ place, text, update }) => ({
      ...{ op: 'text' as const, ...place },
      ...{ generation: text.generation, update },
    })),
    texts: changes.map(({ place, after }) => ({ ...place, content: after })),
    contents: changes.map(({ place, text, after }) => ({ ...place, before: text.content, after })),
  };
}

/** One step for undo, for all of them. Whatever has been locked meanwhile stays as it is. */
export async function restyleAll(
  session: Pick<BoardSession, 'view' | 'perform' | 'textTools'>,
  ids: readonly Id[],
  mayProtect: boolean,
  change: (objects: readonly BoardObject[], withLook: WithLook) => Styled,
): Promise<void> {
  const { withLook } = await session.textTools();
  const objects = ids
    .flatMap((id) => session.view.get(id) ?? [])
    .filter((object) => !isFixed(object, mayProtect));
  const gesture = change(objects, withLook);
  if (gesture.operations.length === 0) return;
  session.perform({ ...gesture, selectBefore: ids, selectAfter: ids });
}

export async function styleWhole(
  session: Pick<BoardSession, 'view' | 'perform' | 'textTools'>,
  ids: readonly Id[],
  change: WordLookChange | Style,
  mayProtect: boolean,
): Promise<void> {
  await restyleAll(session, ids, mayProtect, (objects, withLook) =>
    'type' in change
      ? withWholeLook(objects, change, withLook)
      : withWholeStyle(objects, change, withLook),
  );
}
