import type { ObjectOf, Preferences } from '@zukumi/model';
import type { IconName } from '../look/icons';
import { sharedValue } from '../selection/properties';
import { canReverse } from './offered';
import { routeIcons } from './route-icons';

type Look = Preferences['toolDefaults']['connector'];
export type ConnectorBar = { readonly [K in keyof Look]: Look[K] | undefined } & {
  readonly canSwap: boolean;
  readonly labelTarget: ObjectOf<'connector'> | undefined;
};

/** Unshared choices stay blank, even when both tips of each line are equal. */
export function connectorBar(lines: readonly ObjectOf<'connector'>[]): ConnectorBar {
  return {
    startTip: sharedValue(lines, 'startTip'),
    endTip: sharedValue(lines, 'endTip'),
    route: sharedValue(lines, 'route'),
    strokeWidth: sharedValue(lines, 'strokeWidth'),
    strokeStyle: sharedValue(lines, 'strokeStyle'),
    color: sharedValue(lines, 'color'),
    canSwap: canReverse(lines),
    labelTarget: lines.length === 1 ? lines[0] : undefined,
  };
}

/** The button represents all three rows, each row keeps its own selection. */
export function lineIcon({ route, strokeWidth, strokeStyle }: ConnectorBar): IconName | undefined {
  if (route === undefined || strokeWidth === undefined || strokeStyle === undefined) return;
  return routeIcons[route];
}

/** A mixed tip must not overwrite the person's last choice. */
export function swappedTips({ startTip, endTip }: ConnectorBar): Partial<Look> {
  return {
    ...(endTip !== undefined && { startTip: endTip }),
    ...(startTip !== undefined && { endTip: startTip }),
  };
}
