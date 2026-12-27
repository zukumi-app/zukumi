import { type ObjectKind } from './kinds/index.ts';
import { type BoardObject, type ObjectOf } from './objects.ts';

const assignableKinds = ['note', 'card', 'shape'] as const satisfies readonly ObjectKind[];
type AssignableKind = (typeof assignableKinds)[number];
export type Assignable = { [K in AssignableKind]: ObjectOf<K> }[AssignableKind];

/** Whether somebody can take care of the object. A pad only names who may take notes from it. */
export function isAssignable(object: BoardObject): object is Assignable {
  return assignableKinds.some((kind) => kind === object.kind);
}
