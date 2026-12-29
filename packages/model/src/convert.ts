import type { Id, Point } from './base.ts';
import { toCoordinate } from './kinds/definition.ts';
import { card } from './kinds/card.ts';
import { silentDensity } from './kinds/density.ts';
import { hasProperty, type ObjectKind, type PropsByKind } from './kinds/index.ts';
import { note, noteSizeNear } from './kinds/note.ts';
import { withConversion } from './object-changes.ts';
import { objectSize, withSentProps, type BoardObject, type ObjectOf } from './objects.ts';
import { isSameValue } from './values.ts';
import { usualProps } from './usual-props.ts';

/** Kinds that can become each other. */
export const convertible = ['note', 'shape', 'card'] as const satisfies readonly ObjectKind[];
export type ConvertibleKind = (typeof convertible)[number];
type Convertible = { [K in ConvertibleKind]: Pick<ObjectOf<K>, 'kind' | 'props'> }[ConvertibleKind];
type Values = Readonly<Record<string, unknown>>;
type Length = number | 'content';

/** Paper for objects without any. */
const usualColor = { note: note.defaults().color, card: card.defaults().color } as const;

export function isConvertible(kind: string): kind is ConvertibleKind {
  return convertible.some((each) => each === kind);
}

/**
 * The object as another kind with the same centre. What the new kind does not know is retained.
 * Converting back brings it back, except where its counterpart has been changed since. `null` if one
 * of the kinds cannot be converted.
 */
export function convertObject(
  object: BoardObject,
  kind: ObjectKind,
  actor: Id | null,
): BoardObject | null {
  const { kind: before } = object;
  if (!(before === 'note' || before === 'shape' || before === 'card')) return null;
  if (!isConvertible(kind)) return null;
  if (before === kind) return object;
  const { retained = {} } = object;
  // Only cards have a due date. One that says nothing about its density is compact.
  const silent = Object.hasOwn(retained, 'due') ? silentDensity : {};
  const known = Object.fromEntries(
    Object.entries({ author: actor, ...silent, ...retained, ...object.props }).filter(([name]) =>
      hasProperty(kind, name),
    ),
  );
  // The properties of the other kind, complete because of its defaults.
  const usual = convertibleOf(kind, object, known);
  const counterparts = counterpartsOf(usual, before);
  const taken = counterpartsOf(object, kind).filter((values, index) => {
    const isRetained = Object.keys(values).every((name) => Object.hasOwn(retained, name));
    return !isRetained || !hasValues(object.props, counterparts[index] ?? {});
  });
  const props = { ...usual.props, ...Object.fromEntries(taken.flatMap(Object.entries<unknown>)) };
  const converted = convertibleOf(kind, object, props);
  return withConversion(object, {
    kind,
    props: { ...converted.props, ...centredPlace(object, converted) },
    retained: Object.fromEntries(
      Object.entries({ ...retained, ...object.props }).filter(([name]) => !hasProperty(kind, name)),
    ),
  });
}

function convertibleOf<K extends ConvertibleKind>(
  kind: K,
  { props: { x, y, order } }: Pick<BoardObject, 'props'>,
  props: object,
): { [Each in K]: { kind: Each; props: PropsByKind[Each] } }[K] {
  return withSentProps({ kind, props: usualProps(kind, { x, y, order }) }, props);
}

/** What the other kind takes over under other names: size and colour. Each part only counts whole. */
function counterpartsOf(object: Convertible, other: ConvertibleKind): Values[] {
  switch (object.kind) {
    case 'note':
      return other === 'shape' ? [{ ...objectSize(object) }, { fill: object.props.color }] : [];
    case 'shape': {
      const { width, height, fill } = object.props;
      if (other === 'shape') return [];
      const color = { color: fill === 'none' ? usualColor[other] : fill };
      return other === 'note' ? [noteSizeNear(width, height), color] : [color];
    }
    case 'card':
      return other === 'shape' ? [{ fill: object.props.color }] : [];
  }
}

/** Place at which the other size has the same centre, as far as both heights are known. */
function centredPlace(object: Convertible, converted: Convertible): Point {
  const [before, after] = [objectSize(object), objectSize(converted)];
  const shifted = (place: number, size: Length, newSize: Length): number =>
    size === newSize || size === 'content' || newSize === 'content'
      ? place
      : toCoordinate(place + (size - newSize) / 2);
  return {
    x: shifted(object.props.x, before.width, after.width),
    y: shifted(object.props.y, before.height, after.height),
  };
}

function hasValues(props: object, values: Values): boolean {
  return Object.entries(props)
    .filter(([name]) => Object.hasOwn(values, name))
    .every(([name, value]) => isSameValue(value, values[name]));
}
