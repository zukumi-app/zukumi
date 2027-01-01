import type { Id, ObjectOf, Rect } from '@zukumi/model';
import { CAPTION_GAP } from '../connectors/captions.ts';
import {
  areSameCrossings,
  crossingsOver,
  type Crossing,
  type RunningLine,
} from '../connectors/crossings.ts';
import { courseOf } from '../connectors/way.ts';
import { grow, intersects } from '../geometry.ts';
import { aboutSizeOf, betweenTips, canJump, captionsOn } from '../kinds/connector.ts';
import { drawnWidth } from '../kinds/line-styles.ts';
import type { Way } from '../kinds/kind-view.ts';
import { Obstacles } from './obstacles.ts';
import type { SceneHost } from './scene-host.ts';
import { NO_CROSSINGS, type SceneObject } from './scene-object.ts';

interface Known {
  crossings: readonly Crossing[];
  isCurrent: boolean;
}

/** From this share of all known lines on, looking at every change takes longer than starting anew. */
const MANY = 4;
/** With more lines on their way, bows wait until they lie still, so that every picture is in time. */
const MOST_MOVING = 100;
/** Nobody can follow a line across more others than this, so it runs straight, also across a bundle. */
const MOST_CROSSINGS = 20;

/**
 * Where connectors jump over others: always the upper one, so everybody sees the same. Worked out
 * only for connectors that are drawn, and again only after a change near them.
 */
export class LineCrossings {
  readonly #host: SceneHost;
  readonly #known = new Map<Id, Known>();
  readonly #changed = new Set<Id>();
  readonly #lines = new WeakMap<SceneObject, RunningLine>();
  #index: Obstacles | null = null;
  #layers: readonly SceneObject[] = [];
  /** All connectors from bottom to top. */
  #order: readonly Id[] = [];

  constructor(host: SceneHost) {
    this.#host = host;
  }

  clear(): void {
    this.#known.clear();
    this.#changed.clear();
    this.#index = null;
  }

  /** To be looked at once somebody asks. */
  noteChange(id: Id): void {
    this.#changed.add(id);
  }

  /** The same list as before, if nothing about it is different. */
  of(entry: SceneObject): readonly Crossing[] {
    const { object, rect } = entry;
    if (object.kind !== 'connector' || !canJump(object)) return NO_CROSSINGS;
    this.#catchUp();
    const known = this.#known.get(object.id);
    if (known?.isCurrent === true) return shownOf(known.crossings);
    const found = this.#over(entry, this.#near(rect));
    const before = known?.crossings ?? NO_CROSSINGS;
    const crossings = areSameCrossings(before, found) ? before : found;
    this.#known.set(object.id, { crossings, isCurrent: true });
    return shownOf(crossings);
  }

  /** For connectors on their way: over each other, and over those that lie still. */
  whileMoving(
    moving: readonly SceneObject[],
    isAtRest: (entry: SceneObject) => boolean,
  ): (readonly Crossing[])[] {
    if (moving.length > MOST_MOVING) return moving.map(() => NO_CROSSINGS);
    this.#catchUp();
    const ids = new Set(moving.map(({ object }) => object.id));
    return moving.map((entry) => {
      if (entry.object.kind !== 'connector' || !canJump(entry.object)) return NO_CROSSINGS;
      const still = this.#near(entry.rect).filter(
        (other) => !ids.has(other.object.id) && isAtRest(other),
      );
      return shownOf(this.#over(entry, [...still, ...moving]));
    });
  }

  #over(entry: SceneObject, others: readonly SceneObject[]): Crossing[] {
    const own = this.#lineOf(entry);
    if (own === null) return [];
    const layer = this.#layerOf(entry);
    return others.flatMap((other) => {
      if (this.#layerOf(other) >= layer || !intersects(other.rect, entry.rect)) return [];
      if (this.#host.isApart(other.object.id)) return [];
      const line = this.#lineOf(other);
      return line === null ? [] : crossingsOver(own, line);
    });
  }

  /** One on its way may be a copy from before the layers were numbered. */
  #layerOf({ object, layer }: SceneObject): number {
    return this.#host.get(object.id)?.layer ?? layer;
  }

  #lineOf(entry: SceneObject): RunningLine | null {
    const { object, way } = entry;
    if (object.kind !== 'connector' || object.props.route === 'curved') return null;
    const known = this.#lines.get(entry);
    if (known !== undefined) return known;
    const line = runningLineOf(object, way);
    this.#lines.set(entry, line);
    return line;
  }

  #near(rect: Rect): SceneObject[] {
    this.#index ??= new Obstacles(
      this.#order.flatMap((id) => {
        const entry = this.#host.get(id);
        return entry === undefined ? [] : { id, rect: entry.rect };
      }),
    );
    return this.#index.within(rect).flatMap(({ id }) => this.#host.get(id) ?? []);
  }

  #catchUp(): void {
    const { layers } = this.#host;
    if (layers !== this.#layers) {
      this.#layers = layers;
      this.#sort(layers);
    }
    if (this.#changed.size === 0) return;
    this.#index = null;
    const changed = new Set(this.#changed);
    this.#changed.clear();
    const lines = [...changed].flatMap((id) => this.#host.get(id) ?? []);
    const areMany = changed.size > this.#known.size / MANY;
    for (const [id, known] of this.#known) {
      const entry = this.#host.get(id);
      if (entry === undefined) this.#known.delete(id);
      else if (areMany || changed.has(id)) known.isCurrent = false;
      else if (known.isCurrent) known.crossings = this.#renewed(entry, known, changed, lines);
    }
  }

  /** Only what the changed lines have to do with it. Everything else stays as it is. */
  #renewed(
    entry: SceneObject,
    { crossings }: Known,
    changed: ReadonlySet<Id>,
    lines: readonly SceneObject[],
  ): readonly Crossing[] {
    const before = crossings.filter(({ line }) => changed.has(line));
    const now = this.#over(entry, lines);
    if (areSameCrossings(before, now)) return crossings;
    return [...crossings.filter(({ line }) => !changed.has(line)), ...now];
  }

  /** Somebody may have changed the order without changing any connector, for example of their frame. */
  #sort(layers: readonly SceneObject[]): void {
    const order = layers.flatMap(({ object }) => (object.kind === 'connector' ? object.id : []));
    const [before, now] = [new Set(this.#order), new Set(order)];
    const stayed = this.#order.filter((id) => now.has(id));
    const isSame = order.filter((id) => before.has(id)).every((id, index) => id === stayed[index]);
    this.#order = order;
    this.#index = null;
    for (const [id, known] of this.#known) {
      if (!now.has(id)) this.#known.delete(id);
      else if (!isSame) known.isCurrent = false;
    }
  }
}

function shownOf(crossings: readonly Crossing[]): readonly Crossing[] {
  return crossings.length > MOST_CROSSINGS ? NO_CROSSINGS : crossings;
}

/** The connector as others run across it. Its texts count as about as large as they are. */
function runningLineOf(object: ObjectOf<'connector'>, way: Way): RunningLine {
  const course = courseOf(way);
  const captions = captionsOn(object, way, (field) => aboutSizeOf(object, field));
  return {
    id: object.id,
    strokeWidth: drawnWidth(object.props.strokeWidth, object.props.strokeStyle),
    straights: course.straights,
    between: betweenTips(object, course),
    covers: captions.map(({ box }) => ({ ...box, ...grow(box, CAPTION_GAP) })),
  };
}
