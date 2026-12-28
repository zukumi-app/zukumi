import type { AnyObjectOf, Id, ObjectKind, PropsByKind } from '@zukumi/model';
import { boardObject } from '../board/test-support';

/** An object whose type tells its kind. The kind passed on is the one the object gets. */
export function objectOf<K extends ObjectKind>(
  kind: K,
  props: Partial<PropsByKind[K]>,
  options: { id: Id; text?: string },
): AnyObjectOf<K> {
  return boardObject(kind, props, options);
}
