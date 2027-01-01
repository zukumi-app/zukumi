import {
  emojiOf,
  isReadText,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Operation,
  type Rect,
} from '@zukumi/model';
import { targetOf } from '../kinds/link_card/link-address';
import { fieldsOf, textIn } from '../outline/words';

export type ChangeSummary =
  | { readonly type: 'added'; readonly kind: ObjectKind; readonly neighbour: string | null }
  | { readonly type: 'several_added'; readonly count: number }
  | { readonly type: 'deleted'; readonly count: number }
  | { readonly type: 'deleted_with_connectors'; readonly count: number; readonly lines: number }
  | { readonly type: 'changed'; readonly count: number }
  | { readonly type: Switched; readonly count: number };

/** What people can switch on and off, and whose effect they do not see at once. */
type Switched = 'locked' | 'unlocked' | 'protected' | 'unprotected';

const longestQuote = 40;
/** Signs that only give words a look. */
const looks = /^ *(?:#+|>) |^[ |:=*_-]+$|\*\*|~~|[|`]/gm;

/** Sums up a gesture for a short confirmation. Expects the board after the change. */
export function describeChange(
  operations: readonly Operation[],
  view: DocumentView,
  boundsOf: (id: Id) => Rect | null,
  connectorsAlong = 0,
): ChangeSummary {
  const deleted = operations.filter(({ op }) => op === 'delete');
  if (connectorsAlong > 0) {
    const count = deleted.length - connectorsAlong;
    return { type: 'deleted_with_connectors', count, lines: connectorsAlong };
  }
  // New objects take the place of old ones, as the pieces of a line do.
  if (deleted.length > 0 && deleted.length < operations.length) {
    return { type: 'changed', count: deleted.length };
  }
  const added = operations.filter((operation) => operation.op === 'create');
  // A connector only goes along with what it connects.
  const count = added.filter(({ kind }) => kind !== 'connector').length;
  if (count > 1) return { type: 'several_added', count };
  const [created] = added;
  if (created !== undefined) {
    const neighbour = neighbourText(created.object, view, boundsOf);
    return { type: 'added', kind: created.kind, neighbour };
  }
  const objects = new Set(operations.map(({ object }) => object));
  const isDeletion = operations.every(({ op }) => op === 'delete');
  const type = isDeletion ? 'deleted' : (switchedBy(operations) ?? 'changed');
  return { type, count: objects.size };
}

function switchedBy(operations: readonly Operation[]): Switched | null {
  const kinds = new Set(operations.map(switchedByOne));
  const [only = null] = kinds;
  return kinds.size === 1 ? only : null;
}

function switchedByOne(operation: Operation): Switched | null {
  if (operation.op !== 'set') return null;
  const [[name, value] = [], another] = Object.entries<unknown>(operation.props);
  if (another !== undefined) return null;
  if (name === 'locked') return value === true ? 'locked' : 'unlocked';
  if (name === 'protected') return value === true ? 'protected' : 'unprotected';
  return null;
}

/** First words of an object, for names and quotes. */
export function shortText(object: BoardObject): string {
  const text = wholeText(object).replaceAll(/\s+/g, ' ').trim();
  return text.length <= longestQuote ? text : `${beginningOf(text).trimEnd()}…`;
}

/** Never ends within a character, which can consist of several signs. */
function beginningOf(text: string): string {
  const next = new Intl.Segmenter().segment(text).containing(longestQuote);
  return text.slice(0, next?.index ?? longestQuote);
}

/** The same, or other words for an object that says nothing. */
export function shortTextOr(object: BoardObject, otherwise: string): string {
  const text = shortText(object);
  return text === '' ? otherwise : text;
}

/** What an object says, also if it does not say it with a text of its own. */
function wholeText(object: BoardObject): string {
  if (object.kind === 'image') return object.props.alternative;
  if (object.kind === 'sticker') return emojiOf(object.props.emoji);
  if (object.kind === 'link_card') {
    const { title, url } = object.props;
    return title === '' ? targetOf(url) : title;
  }
  const texts = fieldsOf(object).map((field) => textIn(object, field));
  if (isReadText(object) && object.props.readAs === 'markdown') {
    return texts.join().replaceAll(looks, ' ');
  }
  // No text of a connector stands for the others.
  return object.kind === 'connector' ? texts.join(', ') : (texts.find((text) => text !== '') ?? '');
}

/** Text of the nearest object that has any. */
function neighbourText(
  id: Id,
  view: DocumentView,
  boundsOf: (id: Id) => Rect | null,
): string | null {
  const own = boundsOf(id);
  if (own === null) return null;
  const others = [...view.ids()].flatMap((other) => {
    const object = other === id ? undefined : view.get(other);
    const bounds = object === undefined ? null : boundsOf(other);
    return object === undefined || bounds === null
      ? []
      : [{ object, distance: distanceBetween(bounds, own) }];
  });
  for (const { object } of others.toSorted((a, b) => a.distance - b.distance)) {
    const text = shortText(object);
    if (text !== '') return text;
  }
  return null;
}

function distanceBetween(first: Rect, second: Rect): number {
  const [from, to] = [middle(first), middle(second)];
  return Math.hypot(from.x - to.x, from.y - to.y);
}

function middle({ x, y, width, height }: Rect): { x: number; y: number } {
  return { x: x + width / 2, y: y + height / 2 };
}
