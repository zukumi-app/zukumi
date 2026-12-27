import {
  emojiOf,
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
  | { readonly type: 'changed'; readonly count: number }
  | { readonly type: Switched; readonly count: number };

/** What people can switch on and off, and whose effect they do not see at once. */
type Switched = 'locked' | 'unlocked' | 'protected' | 'unprotected';

const longestQuote = 40;

/** Sums up a gesture for a short confirmation. Expects the board after the change. */
export function describeChange(
  operations: readonly Operation[],
  view: DocumentView,
  boundsOf: (id: Id) => Rect | null,
): ChangeSummary {
  const deleted = operations.filter(({ op }) => op === 'delete');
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
  return text.length <= longestQuote ? text : `${text.slice(0, longestQuote).trimEnd()}…`;
}

/** What an object says, also if it does not say it with a text of its own. */
function wholeText(object: BoardObject): string {
  switch (object.kind) {
    case 'image':
      return object.props.alternative;
    case 'link_card':
      return object.props.title || targetOf(object.props.url);
    case 'sticker':
      return emojiOf(object.props.emoji);
    // None of them stands for the others.
    case 'connector':
      return fieldsOf(object)
        .map((field) => textIn(object, field))
        .join(', ');
    default:
      return (
        fieldsOf(object)
          .map((field) => textIn(object, field))
          .find((text) => text !== '') ?? ''
      );
  }
}

/** Text of the nearest object that has any. */
function neighbourText(
  id: Id,
  view: DocumentView,
  boundsOf: (id: Id) => Rect | null,
): string | null {
  const own = boundsOf(id);
  if (own === null) return null;
  let nearest: { text: string; distance: number } | null = null;
  for (const other of view.ids()) {
    const object = other === id ? undefined : view.get(other);
    const bounds = object === undefined ? null : boundsOf(other);
    if (object === undefined || bounds === null) continue;
    const distance = Math.hypot(middle(bounds).x - middle(own).x, middle(bounds).y - middle(own).y);
    const text = shortText(object);
    if (text !== '' && (nearest === null || distance < nearest.distance))
      nearest = { text, distance };
  }
  return nearest?.text ?? null;
}

function middle({ x, y, width, height }: Rect): { x: number; y: number } {
  return { x: x + width / 2, y: y + height / 2 };
}
