import { reversed, type ConnectorEnd, type Id, type Operation, type Point } from '@zukumi/model';
import { rounded } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { ConnectorEndGrip } from '../tools/tool.ts';
import { keptPoints } from './line-points.ts';
import { endAtEdge } from './linking.ts';
import { placeOf } from './marks.ts';

export interface ChosenEnd {
  readonly object: Id;
  readonly end: ConnectorEndGrip;
}

/** Connectors lead the other way. Those with equal tips would look the same. */
export function reverseOperations(entries: readonly SceneObject[]): Operation[] {
  return entries.flatMap(({ object }): Operation[] =>
    object.kind === 'connector' && object.props.startTip !== object.props.endTip
      ? [{ op: 'set', object: object.id, props: reversed(object.props) }]
      : [],
  );
}

/** These ends find their place at an object by themselves. Those that do already stay unchanged. */
export function loosenOperations(
  entries: readonly SceneObject[],
  scene: SceneView,
  names: readonly ConnectorEndGrip[] = ['start', 'end'],
): Operation[] {
  return entries.flatMap(({ object }): Operation[] => {
    if (object.kind !== 'connector') return [];
    const fixed = names.filter((name) => object.props[name].anchor !== null);
    if (fixed.length === 0) return [];
    const props = Object.fromEntries(
      fixed.map((name) => [name, { ...object.props[name], anchor: null }]),
    );
    // Its points would move along with an end that touches elsewhere.
    return [
      { op: 'set', object: object.id, props: { ...props, ...keptPoints(object, props, scene) } },
    ];
  });
}

/**
 * An end moved by the keyboard, along the edge if it is at an object. Null if there is nowhere to go
 * in this direction.
 */
export function endMovedBy(
  { object: connector, way }: SceneObject,
  name: ConnectorEndGrip,
  by: Point,
  scene: SceneView,
): ConnectorEnd | null {
  if (connector.kind !== 'connector') return null;
  const { x, y } = placeOf(name === 'start' ? way[0] : way.at(-1));
  const to = { x: x + by.x, y: y + by.y };
  const { object } = connector.props[name];
  const target = object === null ? undefined : scene.get(object);
  if (target === undefined) return { object, anchor: null, x: rounded(to.x), y: rounded(to.y) };
  const next = endAtEdge(target, to);
  return Math.hypot(next.x - x, next.y - y) < 0.01 ? null : next;
}
