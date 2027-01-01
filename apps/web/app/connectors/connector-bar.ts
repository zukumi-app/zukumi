import { kinds, type ObjectOf } from '@zukumi/model';
import type { Preferences } from '@zukumi/model/service';
import { sharedValue } from '../selection/properties';
import { canReverse } from './offered';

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
    avoidsObjects: sharedValue(lines, 'avoidsObjects'),
    jumpsLines: sharedValue(lines, 'jumpsLines'),
    strokeWidth: sharedValue(lines, 'strokeWidth'),
    strokeStyle: sharedValue(lines, 'strokeStyle'),
    color: sharedValue(lines, 'color'),
    canSwap: canReverse(lines),
    labelTarget: lines.length === 1 ? lines[0] : undefined,
  };
}

interface Habit {
  readonly name: 'avoidsObjects' | 'jumpsLines';
  /** Has no effect on a shape that all chosen lines share. */
  readonly isIdle: boolean;
  /** Differs from new lines in a way that anybody can see. */
  readonly isInUse: boolean;
}

/** What a way has beyond its shape. */
export function habitsOf(bar: Pick<ConnectorBar, 'route' | Habit['name']>): Habit[] {
  const { route } = bar;
  const usual = kinds.connector.defaults();
  const idle = [
    { name: 'avoidsObjects', isIdle: route !== undefined && route !== 'elbow' },
    { name: 'jumpsLines', isIdle: route === 'curved' },
  ] as const;
  return idle.map(({ name, isIdle }) => ({
    name,
    isIdle,
    isInUse: !isIdle && bar[name] !== usual[name],
  }));
}

/** A mixed tip must not overwrite the person's last choice. */
export function swappedTips({ startTip, endTip }: ConnectorBar): Partial<Look> {
  return {
    ...(endTip !== undefined && { startTip: endTip }),
    ...(startTip !== undefined && { endTip: startTip }),
  };
}
