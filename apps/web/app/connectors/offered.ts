import { captionsOf, type BoardObject } from '@zukumi/model';
import type { ConnectorAction } from '../selection/object-action';
import { hasRoomForCaption } from './caption-bar';

/** Whether it would show if these connectors led the other way. */
export function canReverse(objects: readonly BoardObject[]): boolean {
  return objects.some(
    (object) => object.kind === 'connector' && object.props.startTip !== object.props.endTip,
  );
}

/** What a person can do with the connectors among these unlocked objects. */
export function offeredForConnectors(objects: readonly BoardObject[]): readonly ConnectorAction[] {
  const connectors = objects.flatMap((object) => (object.kind === 'connector' ? [object] : []));
  if (connectors.length === 0) return [];
  const [only] = objects.length === 1 ? connectors : [];
  const isAnyFixed = connectors.some(
    ({ props: { start, end } }) => start.anchor !== null || end.anchor !== null,
  );
  return [
    'reverse',
    ...(only !== undefined && hasRoomForCaption(only) ? (['add_caption'] as const) : []),
    ...(only !== undefined && captionsOf(only).length > 0 ? (['choose_caption'] as const) : []),
    ...(isAnyFixed ? (['loosen_ends'] as const) : []),
    ...(objects.length === 1 ? (['choose_start', 'choose_end'] as const) : []),
    ...(objects.length === 1 && !connectors.some(({ props }) => props.protected)
      ? (['insert_step'] as const)
      : []),
  ];
}
