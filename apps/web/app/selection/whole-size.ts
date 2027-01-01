import {
  cardLetters,
  isBlank,
  isSameValue,
  mindmapTopic,
  mostNoteFontSize,
  shareForSize,
  sizeWithShare,
  textOf,
  usualFontSize,
  type BoardObject,
  type Id,
  type Mark,
  type Operation,
  type OwnText,
  type RichText,
  type TextChange,
  type TextField,
} from '@zukumi/model';
import type { BoardSession } from '../connection/board-session';
import type { TextTools } from '../connection/session-contract';
import { ofKind } from './properties';
import { mostTextSize, nextListedSize } from './text-sizes';
import { marksIn, shareIn } from './text-style';

/** Size of the letters in each text of an object whose characters carry their size themselves. */
function lettersIn(object: BoardObject): readonly (readonly [field: string, fontSize: number])[] {
  if (object.kind === 'note') return [['text', usualFontSize]];
  if (object.kind === 'card') return Object.entries(cardLetters[object.props.density]);
  if (object.kind !== 'mindmap_node') return [];
  return [['text', mindmapTopic[object.props.density].fontSize]];
}

const isWritten = (object: BoardObject): boolean =>
  Object.values(object.texts).some(({ content }) => !isBlank(content));

/** Whether all of them have words whose size can be chosen at once, although no property holds it. */
export function hasWholeSize(objects: readonly BoardObject[]): boolean {
  return (
    objects.length > 0 &&
    objects.every((object) => lettersIn(object).length > 0) &&
    objects.some(isWritten)
  );
}

/** A note takes no larger one, so together with a note nothing larger is offered. */
export function mostSizeFor(objects: readonly BoardObject[]): number {
  return objects.some(({ kind }) => kind === 'note') ? mostNoteFontSize : mostTextSize;
}

/** Font size a text really has, `null` as long as nobody can know. */
export type ShownSize = (object: BoardObject) => number | null;

/** `null` if nobody has chosen one, `undefined` for several. */
export function wholeSizeOf(
  objects: readonly BoardObject[],
  shownSize: ShownSize,
): number | null | undefined {
  const sizes = objects.filter(isWritten).flatMap((object) => sizesIn(object, shownSize));
  const [first = null] = sizes;
  return sizes.every((size) => size === first) ? first : undefined;
}

/** How large the words are that nobody has given a size, `undefined` if they differ. */
export function usualSizeOf(
  objects: readonly BoardObject[],
  shownSize: ShownSize,
): number | undefined {
  const sizes = objects
    .filter(isWritten)
    .flatMap((object) =>
      object.kind === 'note' ? [shownSize(object)] : lettersIn(object).map(([, size]) => size),
    );
  const [first] = sizes;
  return sizes.every((size) => size === first) ? (first ?? undefined) : undefined;
}

function sizesIn(object: BoardObject, shownSize: ShownSize): (number | null)[] {
  if (object.kind === 'note') {
    const limit = object.props.fontSizeLimit;
    const whole = limit === null ? null : (shownSize(object) ?? limit);
    const real = shownSize(object) ?? limit ?? usualFontSize;
    return marksIn(object).map((marks) => sizeIn(marks, real) ?? whole);
  }
  return lettersIn(object).flatMap(([field, fontSize]) =>
    (object.texts[field]?.content.content ?? []).flatMap(({ content = [] }) =>
      content.map(({ marks = [] }) => sizeIn(marks, fontSize)),
    ),
  );
}

function sizeIn(marks: readonly Mark[], fontSize: number): number | null {
  const share = shareIn(marks);
  return share === null ? null : sizeWithShare(fontSize, share);
}

interface Sized {
  readonly operations: readonly Operation[];
  readonly texts: readonly OwnText[];
  /** For undo. */
  readonly contents: readonly TextChange[];
}

type Written = Pick<ReturnType<TextTools['withLook']>, 'update' | 'after'>;

/** Changes every written text whose characters carry their size themselves. */
function withTexts(
  objects: readonly BoardObject[],
  notes: readonly Operation[],
  change: (text: TextField, usual: number) => Written,
): Sized {
  const changes = objects.flatMap((object) =>
    lettersIn(object).flatMap(([field, usual]) => {
      const text = textOf(object, field);
      if (text === undefined || isBlank(text.content)) return [];
      const written = change(text, usual);
      if (isSameValue(written.after, text.content)) return [];
      return [{ place: { object: object.id, field }, text, ...written }];
    }),
  );
  return {
    operations: [
      ...notes,
      ...changes.map(({ place, text, update }): Operation => ({
        ...{ op: 'text', ...place },
        ...{ generation: text.generation, update },
      })),
    ],
    texts: changes.map(({ place, after }) => ({ ...place, content: after })),
    contents: changes.map(({ place, text, after }) => ({ ...place, before: text.content, after })),
  };
}

const limited = (note: BoardObject, fontSizeLimit: number | null): Operation[] =>
  note.kind === 'note' && note.props.fontSizeLimit !== fontSizeLimit
    ? [{ op: 'set', object: note.id, props: { fontSizeLimit } }]
    : [];

const shareOf = (fontSize: number | null, usual: number): number | null =>
  fontSize === null || fontSize === usual ? null : shareForSize(fontSize, usual);

const othersThanNotes = (objects: readonly BoardObject[]): readonly BoardObject[] =>
  objects.filter(({ kind }) => kind !== 'note');

/**
 * Gives all words one size, `null` for the usual one. A note goes on fitting its text and takes the size
 * as its greatest, which takes away the sizes of single words. Elsewhere each character gets it.
 */
export function withWholeSize(
  objects: readonly BoardObject[],
  fontSize: number | null,
  { withLook }: Pick<TextTools, 'withLook'>,
): Sized {
  const notes = objects.flatMap((object) => limited(object, fontSize));
  const inNotes = withTexts(ofKind(objects, 'note'), notes, (text) =>
    withLook(text, { size: null }),
  );
  const elsewhere = withTexts(othersThanNotes(objects), [], (text, usual) =>
    withLook(text, { size: shareOf(fontSize, usual) }),
  );
  return {
    operations: [...inNotes.operations, ...elsewhere.operations],
    texts: [...inNotes.texts, ...elsewhere.texts],
    contents: [...inNotes.contents, ...elsewhere.contents],
  };
}

/** Every size among the words goes to its next one. */
export function withSteppedSizes(
  objects: readonly BoardObject[],
  { by, shownSize }: { readonly by: 1 | -1; readonly shownSize: ShownSize },
  { contentUpdate }: Pick<TextTools, 'contentUpdate'>,
): Sized {
  const next = (size: number): number => nextListedSize(size, by, 72) ?? size;
  const notes = objects.filter(isWritten).flatMap((object) => {
    const size = object.kind === 'note' ? shownSize(object) : null;
    return size === null ? [] : limited(object, next(size));
  });
  return withTexts(othersThanNotes(objects), notes, (text, usual) => {
    const after = withSizes(text.content, (marks) =>
      shareOf(next(sizeIn(marks, usual) ?? usual), usual),
    );
    return { after, update: contentUpdate(text, after) };
  });
}

function withSizes(
  { content, ...text }: RichText,
  shareFor: (marks: readonly Mark[]) => number | null,
): RichText {
  return {
    ...text,
    content: content.map(({ content: runs, ...line }) => ({
      ...line,
      ...(runs !== undefined && {
        content: runs.map(({ marks = [], ...run }) => {
          const share = shareFor(marks);
          const others = marks.filter(({ type }) => type !== 'size');
          const all: Mark[] =
            share === null ? others : [...others, { type: 'size', attrs: { share } }];
          return { ...run, ...(all.length > 0 && { marks: all }) };
        }),
      }),
    })),
  };
}

/** One step for undo, for all of them. */
export async function sizeWhole(
  session: Pick<BoardSession, 'view' | 'perform' | 'textTools'>,
  ids: readonly Id[],
  change: (objects: readonly BoardObject[], tools: TextTools) => Sized,
): Promise<void> {
  const tools = await session.textTools();
  const objects = ids.flatMap((id) => session.view.get(id) ?? []);
  const gesture = change(objects, tools);
  if (gesture.operations.length === 0) return;
  session.perform({ ...gesture, selectBefore: ids, selectAfter: ids });
}
