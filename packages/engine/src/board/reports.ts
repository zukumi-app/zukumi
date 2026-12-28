import type { Id, Point, Presence } from '@zukumi/model';
import type { EngineOptions, EngineState } from '../contract.ts';
import { centerOf, isSameRect } from '../geometry.ts';
import type { SceneObject } from '../scene/scene-object.ts';

const MOST_MOVING_OBJECTS = 500;

/** Tells the outside what has changed since the last time, and stays silent otherwise. */
export class Reports {
  readonly #options: Pick<EngineOptions, 'onIntent' | 'onState'>;
  #state: EngineState | null = null;
  #presence = '';

  constructor(options: Pick<EngineOptions, 'onIntent' | 'onState'>) {
    this.#options = options;
  }

  state(state: EngineState): void {
    if (this.#state !== null && isSameState(state, this.#state)) return;
    this.#state = state;
    this.#options.onState(state);
  }

  presence(
    at: Point | null,
    moving: { objects: readonly Id[]; by: Point } | null,
    isPointing: boolean,
  ): void {
    const pointer = at === null ? null : { x: Math.round(at.x), y: Math.round(at.y) };
    const reported: Presence['moving'] =
      moving === null || moving.objects.length === 0
        ? null
        : {
            objects: moving.objects.slice(0, MOST_MOVING_OBJECTS),
            dx: moving.by.x,
            dy: moving.by.y,
          };
    const presence = JSON.stringify([pointer, reported, isPointing]);
    if (presence === this.#presence) return;
    this.#presence = presence;
    this.#options.onIntent({ type: 'presence', pointer, moving: reported, isPointing });
  }
}

/** Direction from a point to the nearest object, null on an empty board. */
export function directionOfContent(from: Point, objects: readonly SceneObject[]): number | null {
  let nearest: Point | null = null;
  let distance = Infinity;
  for (const { rect } of objects) {
    const middle = centerOf(rect);
    const next = Math.hypot(middle.x - from.x, middle.y - from.y);
    if (next >= distance) continue;
    nearest = middle;
    distance = next;
  }
  return nearest === null ? null : Math.atan2(nearest.y - from.y, nearest.x - from.x);
}

function isSameState(a: EngineState, b: EngineState): boolean {
  const { selectionBounds: first, ...ownFields } = a;
  const { selectionBounds: second, ...otherFields } = b;
  const others: Readonly<Record<string, unknown>> = otherFields;
  return (
    isSameRect(first, second) &&
    Object.entries(ownFields).every(([name, value]) => value === others[name])
  );
}
