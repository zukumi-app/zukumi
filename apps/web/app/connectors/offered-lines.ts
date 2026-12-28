import { captionsOf, type BoardObject, type ObjectOf } from '@zukumi/model';
import type { ConnectorAction } from '../selection/object-action';
import { hasRoomForCaption } from './caption-bar';

/** What a person can do with the connectors among these unlocked objects. */
export function offeredForConnectors(objects: readonly BoardObject[]): readonly ConnectorAction[] {
  const connectors = objects.flatMap((object) => (object.kind === 'connector' ? [object] : []));
  if (connectors.length === 0) return [];
  const [only] = objects.length === 1 ? connectors : [];
  return ['reverse', ...forCaptions(only), ...forEnds(connectors), ...forOne(only)];
}

type Connector = ObjectOf<'connector'>;

function forCaptions(only: Connector | undefined): readonly ConnectorAction[] {
  if (only === undefined) return [];
  return [
    ...(hasRoomForCaption(only) ? (['add_caption'] as const) : []),
    ...(captionsOf(only).length > 0 ? (['choose_caption'] as const) : []),
  ];
}

function forEnds(connectors: readonly Connector[]): readonly ConnectorAction[] {
  const isAnyFixed = connectors.some(
    ({ props: { start, end } }) => start.anchor !== null || end.anchor !== null,
  );
  return isAnyFixed ? ['loosen_ends'] : [];
}

function forOne(only: Connector | undefined): readonly ConnectorAction[] {
  if (only === undefined) return [];
  return [
    'choose_start',
    'choose_end',
    ...(only.props.protected ? [] : (['insert_step'] as const)),
  ];
}
