import type {
  noteScaleSteps,
  BoardObject,
  ConnectorProps,
  NoteProps,
  ObjectKind,
  ObjectOf,
  ShapeProps,
  TextProps,
} from '@zukumi/model';
import type { Preferences } from '@zukumi/model/service';

/** How everything written on a connector looks. The next connector does not take it over. */
export type CaptionChange = Partial<Pick<ConnectorProps, 'textDirection' | 'fontSize'>>;

/** What the bar changes for a single kind. The look that several kinds share is a style. */
export interface ChangeByKind {
  readonly note: Partial<Pick<NoteProps, 'color' | 'format' | 'scale'>>;
  readonly pad: Partial<Pick<ObjectOf<'pad'>['props'], 'scale'>>;
  readonly text: Partial<Pick<TextProps, 'color' | 'fontSize' | 'readAs' | 'language'>>;
  readonly shape: Partial<Pick<ShapeProps, 'variant'>>;
  readonly connector: Partial<Preferences['toolDefaults']['connector']> & CaptionChange;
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
): (BoardObject & ObjectOf<K>)[] {
  return objects.filter((object): object is BoardObject & ObjectOf<K> => object.kind === kind);
}

export type SizeStep = keyof typeof noteScaleSteps;
