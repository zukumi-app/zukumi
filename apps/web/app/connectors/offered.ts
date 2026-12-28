import type { BoardObject } from '@zukumi/model';

/** Whether it would show if these connectors led the other way. */
export function canReverse(objects: readonly BoardObject[]): boolean {
  return objects.some(
    (object) => object.kind === 'connector' && object.props.startTip !== object.props.endTip,
  );
}
