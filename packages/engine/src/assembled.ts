import {
  changedObject,
  creationLike,
  creationOf,
  without,
  withSentProps,
  type CreatableKind,
  type Operation,
  type PropsByKind,
} from '@zukumi/model';
import type { ObjectTemplate } from './contract.ts';

export { changedObject, creationOf, withSentProps };

/** The same change with some other properties. Of several kinds, only what they share. */
export function changedOperation<Change extends Extract<Operation, { op: 'create' | 'set' }>>(
  operation: Change,
  props: Partial<Pick<Change['props'], keyof Change['props']>>,
): Change {
  return { ...operation, props: { ...operation.props, ...props } };
}

/** The look of an object, without its place and without its state on the board. */
export function templateLike<K extends CreatableKind>({
  kind,
  props,
}: {
  readonly kind: K;
  readonly props: PropsByKind[K];
}): ObjectTemplate<K> {
  const { props: written } = creationLike({ kind, props }, '');
  return {
    kind,
    props: without(written, 'x', 'y', 'order', 'parent', 'groups', 'locked', 'protected'),
  };
}
