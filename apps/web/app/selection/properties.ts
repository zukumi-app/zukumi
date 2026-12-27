import {
  changeNoteFormat,
  noteScaleSteps,
  objectSize,
  type BoardObject,
  type ConnectorProps,
  type NoteProps,
  type ObjectKind,
  type ObjectOf,
  type Operation,
  type Preferences,
  type ShapeProps,
  type TextProps,
} from '@zukumi/model';

/** How everything written on a connector looks. The next connector does not take it over. */
export type CaptionChange = Partial<Pick<ConnectorProps, 'textDirection' | 'fontSize'>>;

/** What the bar changes for a single kind. The look that several kinds share is a style. */
export interface ChangeByKind {
  readonly note: Partial<Pick<NoteProps, 'color' | 'format' | 'scale'>>;
  readonly text: Partial<Pick<TextProps, 'color' | 'fontSize'>>;
  readonly shape: Partial<Pick<ShapeProps, 'variant'>>;
  readonly connector: Partial<Preferences['toolDefaults']['connector']> & CaptionChange;
}

/** The common kind of a selection, `null` for an empty or mixed one. */
export function commonKind(objects: readonly BoardObject[]): ObjectKind | null {
  const [first] = objects;
  return first !== undefined && objects.every(({ kind }) => kind === first.kind)
    ? first.kind
    : null;
}

/** The value all objects share, `undefined` if they differ. */
export function sharedValue<K extends ObjectKind, P extends keyof ObjectOf<K>['props']>(
  objects: readonly ObjectOf<K>[],
  name: P,
): ObjectOf<K>['props'][P] | undefined {
  const [first] = objects;
  const value = first?.props[name];
  return objects.every((object) => object.props[name] === value) ? value : undefined;
}

export function ofKind<K extends ObjectKind>(
  objects: readonly BoardObject[],
  kind: K,
): ObjectOf<K>[] {
  // The kind decides about the type of the properties.
  return objects.filter((object) => object.kind === kind) as unknown as ObjectOf<K>[];
}

/** Changes all objects of a kind. Objects that already have the values are left out. */
export function changeObjects<K extends keyof ChangeByKind>(
  objects: readonly BoardObject[],
  kind: K,
  change: ChangeByKind[K],
): Operation[] {
  return ofKind(objects, kind).flatMap((object): Operation[] => {
    const props = { ...change, ...followingProps(object as BoardObject, change) };
    const before: Record<string, unknown> = { ...object.props };
    const changed = Object.entries(props).filter(([name, value]) => before[name] !== value);
    return changed.length === 0
      ? []
      : [{ op: 'set', object: object.id, props: Object.fromEntries(changed) }];
  });
}

/** Size and place that have to follow, so that the centre of a note stays where it is. */
function followingProps(object: BoardObject, change: object): Record<string, unknown> {
  if (object.kind !== 'note') return {};
  const { format, scale } = change as ChangeByKind['note'];
  if (scale === undefined)
    return format === undefined ? {} : changeNoteFormat(object.props, format);
  const before = objectSize(object);
  const after = objectSize({ ...object, props: { ...object.props, scale } });
  if (before.height === 'content' || after.height === 'content') return {};
  return {
    x: object.props.x + (before.width - after.width) / 2,
    y: object.props.y + (before.height - after.height) / 2,
  };
}

export type SizeStep = keyof typeof noteScaleSteps;
export const sizeSteps = Object.keys(noteScaleSteps) as SizeStep[];

export function sizeStepOf(scale: number | undefined): SizeStep | undefined {
  return sizeSteps.find((step) => noteScaleSteps[step] === scale);
}

export function noteScaleOf(step: SizeStep): number {
  return noteScaleSteps[step];
}
