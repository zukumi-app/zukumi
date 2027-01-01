import {
  changeNoteFormat,
  changeReading,
  keysOf,
  noteScaleSteps,
  objectSize,
  type BoardObject,
  type ObjectKind,
  type ObjectOf,
  type Operation,
  widthWithLetters,
} from '@zukumi/model';
import { textIn } from '../outline/words';
import { type ChangeByKind, ofKind, type SizeStep } from './properties';

/** The common kind of a selection, `null` for an empty or mixed one. */
export function commonKind(objects: readonly BoardObject[]): ObjectKind | null {
  const [first] = objects;
  return first !== undefined && objects.every(({ kind }) => kind === first.kind)
    ? first.kind
    : null;
}

/** Changes all objects of a kind. Objects that already have the values are left out. */
export function changeObjects<K extends keyof ChangeByKind>(
  objects: readonly BoardObject[],
  kind: K,
  change: ChangeByKind[K],
): Operation[] {
  return ofKind(objects, kind).flatMap((object): Operation[] => {
    const props = { ...change, ...followingProps(object, change) };
    const before: Record<string, unknown> = { ...object.props };
    const changed = Object.entries(props).filter(([name, value]) => before[name] !== value);
    return changed.length === 0
      ? []
      : [{ op: 'set', object: object.id, props: Object.fromEntries(changed) }];
  });
}

/** What has to follow: the centre of a note stays where it is, and so do the letters of a text. */
function followingProps(
  object: BoardObject,
  change: ChangeByKind[keyof ChangeByKind],
): Record<string, unknown> {
  if (object.kind === 'text' && 'fontSize' in change) {
    return { width: widthWithLetters(object.props, change.fontSize) };
  }
  if (object.kind === 'text' && 'readAs' in change) {
    return changeReading(object.props, change.readAs, textIn(object, 'text'));
  }
  return object.kind === 'note' ? followingNote(object, change) : {};
}

function followingNote(
  object: ObjectOf<'note'> & BoardObject,
  change: ChangeByKind[keyof ChangeByKind],
): Record<string, unknown> {
  const scale = 'scale' in change ? change.scale : undefined;
  const format = 'format' in change ? change.format : undefined;
  if (scale === undefined) {
    return format === undefined ? {} : changeNoteFormat(object.props, format);
  }
  const before = objectSize(object);
  const after = objectSize({ ...object, props: { ...object.props, scale } });
  if (before.height === 'content' || after.height === 'content') return {};
  return {
    x: object.props.x + (before.width - after.width) / 2,
    y: object.props.y + (before.height - after.height) / 2,
  };
}

export const sizeSteps: readonly SizeStep[] = keysOf(noteScaleSteps);

export function sizeStepOf(scale: number | undefined): SizeStep | undefined {
  return sizeSteps.find((step) => noteScaleSteps[step] === scale);
}

export function noteScaleOf(step: SizeStep): number {
  return noteScaleSteps[step];
}
