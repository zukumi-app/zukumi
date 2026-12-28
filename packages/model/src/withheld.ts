import { z } from 'zod';
import { idSchema, type Id, type Point, type Rect, type Seq } from './base.ts';
import { outerRect } from './geometry/object-geometry.ts';
import { personRefSchema } from './http.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { toCoordinate } from './kinds/definition.ts';
import { kindDefinition } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import {
  boardObjectSchema,
  propsOf,
  type BoardObject,
  type BoardState,
  type ObjectOf,
} from './objects.ts';
import { detachedReferences, origin, referenceValue } from './references.ts';
import type { ServerOperation } from './server-change.ts';
import { isSameValue } from './values.ts';
import { isVeiled } from './veil.ts';

/** Contents that have left the board, for whoever may see them. */
export const withheldContentsSchema = z.object({
  /** The frame whose contents are hidden, or the hidden object itself. */
  id: idSchema,
  type: z.enum(['frame', 'object']),
  /** `null` if the account no longer exists. */
  hiddenBy: personRefSchema.nullable(),
  objects: z.array(boardObjectSchema),
});
export type WithheldContents = z.infer<typeof withheldContentsSchema>;

/** Empty for everybody else, without saying that there is something. */
export const withheldListSchema = z.object({
  parts: z.array(withheldContentsSchema),
  /** Everybody the objects name. */
  people: z.array(personRefSchema),
});
export type WithheldList = z.infer<typeof withheldListSchema>;

/** A property that named something hidden, and what it says meanwhile. */
export interface DetachedReference {
  readonly object: Id;
  readonly property: string;
  readonly before: unknown;
  readonly after: unknown;
}

/** What has to be kept to bring everything back. */
export interface Withheld {
  readonly objects: readonly BoardObject[];
  readonly detached: readonly DetachedReference[];
}

export interface Withholding extends Withheld {
  readonly operations: readonly ServerOperation[];
}

/** Takes everything in a frame out of the document. The frame itself stays, with its title. */
export function withholdContents(state: BoardState, frame: ObjectOf<'frame'>): Withholding {
  const hidden = withInnerConnectors(state, contentsOf(state, [frame.id]));
  const withholding = withhold(state, hidden, outerRect(frame, lookupIn(state)));
  const veil: ServerOperation = { op: 'set', object: frame.id, props: { isVeiled: true } };
  return { ...withholding, operations: [...withholding.operations, veil] };
}

/** Takes one object out of the document, with everything it holds. */
export function withholdObject(state: BoardState, object: BoardObject): Withholding {
  const hidden = withInnerConnectors(
    state,
    new Set([object.id, ...contentsOf(state, [object.id])]),
  );
  return withhold(state, hidden, outerRect(object, lookupIn(state)));
}

/** Brings everything back. What others have changed in the meantime stays as it is. */
export function releaseContents(
  state: BoardState,
  { objects, detached }: Withheld,
  frame: Id | null,
): ServerOperation[] {
  const known = new Map(objects.map((object) => [object.id, object]));
  const returning = new Set(withoutSecondFigures(state, objects));
  const isThere = (id: Id): boolean => {
    const object = known.get(id);
    return state.objects.has(id) || (object !== undefined && returning.has(object));
  };
  const lastKnown = (id: Id): BoardObject | undefined => known.get(id) ?? state.objects.get(id);
  const puts = [...returning].map((object): ServerOperation => {
    const props = detachedReferences(object, isThere, lastKnown);
    return { op: 'put', object: props === null ? object : withProps(object, props) };
  });
  const sets = [...Map.groupBy(detached, ({ object }) => object)].flatMap(
    ([id, references]): ServerOperation[] => {
      const object = state.objects.get(id);
      if (object === undefined) return [];
      const unchanged = references.filter(({ property, after }) =>
        isSameValue(propsOf(object)[property], after),
      );
      if (unchanged.length === 0) return [];
      const props = Object.fromEntries(unchanged.map(({ property, before }) => [property, before]));
      const missing = detachedReferences(withProps(object, props), isThere, lastKnown);
      return [{ op: 'set', object: id, props: { ...props, ...missing } }];
    },
  );
  const unveil: ServerOperation[] =
    frame === null ? [] : [{ op: 'set', object: frame, props: { isVeiled: false } }];
  return [...puts, ...sets, ...unveil];
}

/** Whoever has got a new figure on the board in the meantime keeps that one. */
function withoutSecondFigures(state: BoardState, objects: readonly BoardObject[]): BoardObject[] {
  const present = new Set(
    [...state.objects.values()].flatMap(({ kind, props }) =>
      kind === 'person_figure' ? [props.person] : [],
    ),
  );
  return objects.filter(
    ({ kind, props }) => kind !== 'person_figure' || !present.has(props.person),
  );
}

/**
 * Since when contents of the board are hidden. Whoever comes back from before has to load everything
 * again, because a list of what has disappeared would tell how much there is.
 */
export function veiledSince({ objects }: BoardState): Seq {
  let since = 0;
  for (const object of objects.values()) {
    if (isVeiled(object)) {
      since = Math.max(since, object.changedSeqs['isVeiled'] ?? object.createdSeq);
    }
  }
  return since;
}

/** Pictures an object shows. */
export function picturesIn({ props }: BoardObject): Id[] {
  return 'media' in props && typeof props.media === 'string' ? [props.media] : [];
}

/** Everything the holders hold, also through other holders. */
function contentsOf({ objects }: BoardState, holders: readonly Id[]): Set<Id> {
  const held = Map.groupBy(objects.values(), ({ props }) => props.parent);
  const contents = new Set<Id>();
  const waiting = [...holders];
  for (let holder = waiting.pop(); holder !== undefined; holder = waiting.pop()) {
    for (const { id } of held.get(holder) ?? []) {
      if (contents.has(id)) continue;
      contents.add(id);
      waiting.push(id);
    }
  }
  return contents;
}

/** Without both of its ends, a connector would only show where something is hidden. */
function withInnerConnectors({ objects }: BoardState, hidden: ReadonlySet<Id>): Set<Id> {
  const inner = [...objects.values()].filter(
    (object) =>
      object.kind === 'connector' &&
      [object.props.start, object.props.end].every((end) => hidden.has(end.object ?? '')),
  );
  return new Set([...hidden, ...inner.map(({ id }) => id)]);
}

function withhold(state: BoardState, hidden: ReadonlySet<Id>, area: Rect): Withholding {
  const objects = [...hidden].flatMap((id) => state.objects.get(id) ?? []);
  const detached = [...state.objects.values()]
    .filter(({ id }) => !hidden.has(id))
    .flatMap((object) => detachedFrom(state, object, hidden, area));
  const sets = [...Map.groupBy(detached, ({ object }) => object)].map(
    ([object, references]): ServerOperation => ({
      op: 'set',
      object,
      props: Object.fromEntries(references.map(({ property, after }) => [property, after])),
    }),
  );
  const deletes = objects.map(({ id }): ServerOperation => ({ op: 'delete', object: id }));
  return { objects, detached, operations: [...sets, ...deletes] };
}

function detachedFrom(
  state: BoardState,
  object: BoardObject,
  hidden: ReadonlySet<Id>,
  area: Rect,
): DetachedReference[] {
  if (object.kind === 'connector') return detachedEnds(state, object, hidden, area);
  return kindDefinition(object.kind).references.flatMap((reference) => {
    const before = referenceValue(object, reference);
    if (!hidden.has(reference.targetOf(before) ?? '')) return [];
    const { property } = reference;
    return [{ object: object.id, property, before, after: reference.detached(before, origin) }];
  });
}

/**
 * The free end lies on the border of the area, on the line from the other end to the middle. The other
 * end forgets where it touched its object, because that points to what is hidden.
 */
function detachedEnds(
  state: BoardState,
  { id: object, props }: ObjectOf<'connector'>,
  hidden: ReadonlySet<Id>,
  area: Rect,
): DetachedReference[] {
  const isHidden = (end: ConnectorEnd): boolean => hidden.has(end.object ?? '');
  const [inner, outer] = isHidden(props.start)
    ? (['start', 'end'] as const)
    : (['end', 'start'] as const);
  if (!isHidden(props[inner])) return [];
  const other = props[outer];
  const target = state.objects.get(other.object ?? '');
  const from = target === undefined ? other : middleOf(outerRect(target, lookupIn(state)));
  const { x, y } = towards(area, from);
  const ends = [
    { property: inner, after: { object: null, anchor: null, x, y } },
    ...(target === undefined
      ? []
      : [
          {
            property: outer,
            after: { ...other, x: toCoordinate(from.x), y: toCoordinate(from.y) },
          },
        ]),
  ];
  return ends.map((end) => ({ object, before: props[end.property], ...end }));
}

/** Where the line from the middle of the area to a point crosses the border. */
function towards(area: Rect, point: Point): Point {
  const middle = middleOf(area);
  const [dx, dy] = [point.x - middle.x, point.y - middle.y];
  if (dx === 0 && dy === 0) return { x: toCoordinate(middle.x), y: toCoordinate(area.y) };
  // An area without any height, such as empty lanes, would divide nothing by nothing.
  const share = Math.min(
    dx === 0 ? Infinity : area.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : area.height / 2 / Math.abs(dy),
  );
  return { x: toCoordinate(middle.x + dx * share), y: toCoordinate(middle.y + dy * share) };
}

function middleOf({ x, y, width, height }: Rect): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

function lookupIn({ objects }: BoardState): (id: Id) => BoardObject | undefined {
  return (id) => objects.get(id);
}
