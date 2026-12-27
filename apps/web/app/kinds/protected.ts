import type { DocumentView, Operation } from '@zukumi/model';

/** Whether changes would touch something that only people with full access may change. */
export function touchesProtected(operations: readonly Operation[], view: DocumentView): boolean {
  return operations.some(({ object }) => view.get(object)?.props.protected === true);
}
