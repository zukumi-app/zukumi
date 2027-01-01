import { assigneesOf } from './assignable.ts';
import type { Id } from './base.ts';
import { captionsOf } from './captions.ts';
import { cellField, columnsOf, rowsOf } from './kinds/table.ts';
import type { ObjectKind } from './kinds/index.ts';
import { acceptsField } from './object-changes.ts';
import type { BoardObject, ObjectOf } from './objects.ts';
import { inOneLine } from './one-line.ts';
import { plainText } from './rich-text.ts';
import { colorOf, type SearchColor } from './search.ts';
import { labelNamesOf } from './label-names.ts';

/** What a board says in one place, without where it stands or how large it is. */
export interface ContentRow {
  readonly object: Id;
  readonly kind: ObjectKind;
  readonly text: string;
  /** Of a card, or the address behind a link. */
  readonly description: string;
  /** Title of the frame around it, empty outside of frames. */
  readonly frame: string;
  readonly color: SearchColor | null;
  readonly labels: readonly string[];
  /** Null without a vote, or where nobody could vote for it. */
  readonly votes: number | null;
  readonly assignees: readonly Id[];
  /** Day as YYYY-MM-DD. */
  readonly due: string | null;
  /** Null for everything that cannot be done. */
  readonly done: boolean | null;
}

export interface ContentFacts {
  get: (id: Id) => BoardObject | undefined;
  /** Result of a vote that has ended. */
  readonly votes: ReadonlyMap<Id, number>;
}

/**
 * Everything people have written, in the order of the objects. Who has written it is not part of it.
 * Frames stand next to what they hold instead of having rows of their own.
 */
export function contentRows(objects: Iterable<BoardObject>, facts: ContentFacts): ContentRow[] {
  return [...objects].flatMap((object): ContentRow[] => {
    if (object.kind === 'frame') return [];
    const isCard = object.kind === 'card';
    const common = {
      object: object.id,
      kind: object.kind,
      frame: frameAround(object, facts),
      color: colorOf(object),
      labels: object.kind === 'note' || isCard ? labelNamesOf(object) : [],
      votes: facts.votes.get(object.id) ?? null,
      assignees: assigneesOf(object),
      due: isCard ? object.props.due : null,
      done: isCard ? object.props.done : null,
    };
    return textsOf(object).map((texts) => ({ ...common, ...texts }));
  });
}

type Texts = Pick<ContentRow, 'text' | 'description'>;

/** One for most objects, one for each cell of a table and each text on a connector. */
function textsOf(object: BoardObject): Texts[] {
  const written = (field: string): string => writtenIn(object, field);
  if (object.kind === 'table') return cellTexts(object, written);
  if (object.kind === 'connector') {
    return captionsOf(object).map(({ field }) => ({ text: written(field), description: '' }));
  }
  if (object.kind === 'card') {
    return [{ text: written('text'), description: written('description') }];
  }
  if (object.kind === 'link_card') {
    const { title, url } = object.props;
    return [{ text: title.trim() === '' ? url : title, description: url }];
  }
  if (object.kind === 'image') {
    const { alternative } = object.props;
    return alternative.trim() === '' ? [] : [{ text: alternative, description: '' }];
  }
  const text = written('text');
  return text === '' ? [] : [{ text, description: '' }];
}

/** Texts of a former kind are kept, but nobody sees them. */
function writtenIn(object: BoardObject, field: string): string {
  const content = acceptsField(object, field) ? object.texts[field]?.content : undefined;
  return content === undefined ? '' : plainText(content).trim();
}

function cellTexts({ props }: ObjectOf<'table'>, written: (field: string) => string): Texts[] {
  return rowsOf(props).flatMap((row) =>
    columnsOf(props).flatMap((column) => {
      const text = written(cellField(row.id, column.id));
      return text === '' ? [] : [{ text, description: '' }];
    }),
  );
}

/** The nearest one, also around a kanban board or a stack that holds the object. */
function frameAround({ props }: BoardObject, facts: ContentFacts): string {
  const holder = props.parent === null ? undefined : facts.get(props.parent);
  if (holder === undefined) return '';
  if (holder.kind !== 'frame') return frameAround(holder, facts);
  const title = holder.texts['text']?.content;
  return title === undefined ? '' : plainText(inOneLine(title)).trim();
}
