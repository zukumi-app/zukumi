import {
  kinds,
  outerRectOf,
  propsOf,
  type BoardObject,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import { boundsOf, grow, moved } from '../geometry.ts';
import { viewOf } from '../kinds/index.ts';
import type { Way } from '../kinds/kind-view.ts';
import { movedGroup } from '../kinds/moved-group.ts';
import {
  type KnownText,
  type SceneObject,
  type Connector,
  NO_CROSSINGS,
  NO_WAY,
  ON_THE_BOARD,
  matrixOf,
} from './scene-object.ts';
import type { Arranged } from './arranged.ts';
import type { SceneTexts } from './texts.ts';
import type { SceneWays } from './ways.ts';

/** Say where an object lies, and nothing about how it looks. */
const placeProps: ReadonlySet<string> = new Set([
  ...['x', 'y', 'order', 'parent', 'groups'],
  // Of connectors. How they look follows from the way in between.
  ...['start', 'end'],
]);
/** Board units. Nobody can see that a way deviates by less. */
const SAME_WAY = 1e-3;

/** Works out everything a scene knows about one object, and keeps what is still true. */
export class Deriving {
  readonly #texts: SceneTexts;
  readonly #ways: SceneWays;
  readonly #arranged: Arranged;

  constructor(texts: SceneTexts, ways: SceneWays, arranged: Arranged) {
    this.#texts = texts;
    this.#ways = ways;
    this.#arranged = arranged;
  }

  derive(object: BoardObject, known: SceneObject | undefined): SceneObject {
    const isSame = known !== undefined && this.#looksLike(known.object, object);
    const elsewhere = isSame ? this.#movedTo(object, known) : null;
    if (elsewhere !== null) return elsewhere;
    const texts = new Map(known?.texts);
    const placed = object.kind === 'connector' ? this.#run(object) : this.#placed(object, texts);
    const extent = this.#texts.extentOf(object, { ...placed, texts });
    const layer = known?.layer ?? 0;
    const drawing = { group: null, crossings: NO_CROSSINGS, isLaidOut: false };
    return { object, texts, layer, ...drawing, ...placed, extent };
  }

  #run(connector: Connector): Placed {
    const way = this.#ways.wayOf(connector);
    const rect = boundsOf(way) ?? { x: 0, y: 0, width: 0, height: 0 };
    const box = { ...rect, rotation: 0, turnsAround: 'center' } as const;
    return { rect, box, matrix: ON_THE_BOARD, way };
  }

  #placed(object: BoardObject, texts: Map<string, KnownText>): Placed {
    const { width, height } = this.#texts.sizeOf(object, texts);
    const { x, y } = object.props;
    const box: TurnedRect = {
      x,
      y,
      width,
      height,
      rotation: 'rotation' in object.props ? object.props.rotation : 0,
      turnsAround: kinds[object.kind].abilities.turnsAround ?? 'center',
    };
    const around = viewOf(object).overhang?.(object) ?? 0;
    const visible: TurnedRect = { ...box, ...grow(box, around) };
    return {
      rect: box.rotation === 0 ? grow({ x, y, width, height }, around) : outerRectOf(visible),
      box: visible,
      matrix: matrixOf(box),
      way: this.#arranged.places.get(object.id)?.way ?? NO_WAY,
    };
  }

  /**
   * An object that only lies somewhere else keeps its size, its texts and its drawing. Null for a
   * connector that runs differently now.
   */
  #movedTo(object: BoardObject, before: SceneObject): SceneObject | null {
    const place =
      object.kind === 'connector' ? this.#wayMoved(object, before) : placeOf(object, before);
    if (place === null) return null;
    const { by, matrix, ...placed } = place;
    const texts = new Map(before.texts);
    for (const [field, text] of texts) {
      if (text.object === before.object) texts.set(field, { ...text, object });
    }
    this.#texts.keepCaptions(before.object, object);
    const extent = moved(before.extent, by);
    const group =
      before.group === null ? null : movedGroup(before.group, { matrix, bounds: extent });
    // The drawing of a connector is in coordinates of the board, so there only the drawing moves.
    const own = object.kind === 'connector' ? ON_THE_BOARD : matrix;
    return { ...before, ...placed, object, texts, extent, group, matrix: own };
  }

  #wayMoved(connector: Connector, before: SceneObject): PlaceElsewhere | null {
    const way = this.#ways.wayOf(connector);
    const by = shiftBetween(before.way, way);
    if (by === null) return null;
    const [a, b, c, d, e, f] = before.group?.matrix ?? ON_THE_BOARD;
    const [rect, box] = [moved(before.rect, by), { ...before.box, ...moved(before.box, by) }];
    return { by, way, rect, box, matrix: [a, b, c, d, e + by.x, f + by.y] };
  }

  /** Whether two versions of an object differ in nothing but their place on the board. */
  #looksLike(before: BoardObject, after: BoardObject): boolean {
    if (before.kind !== after.kind || before.texts !== after.texts) return false;
    if (this.#texts.writing?.object === after.id) return false;
    // Without a change to it, something else has, for example the names of people.
    if (before === after) return after.kind === 'connector';
    if (showsOthers(after) || this.#arranged.places.has(after.id)) return false;
    const [old, now] = [propsOf(before), propsOf(after)];
    const names = Object.keys(now);
    return (
      names.length === Object.keys(old).length &&
      names.every((name) => placeProps.has(name) || now[name] === old[name])
    );
  }
}

/** These show more than what they consist of themselves. */
function showsOthers({ kind }: BoardObject): boolean {
  return kind === 'stack' || kind === 'kanban' || kind === 'mindmap_node';
}

type Placed = Pick<SceneObject, 'rect' | 'box' | 'matrix' | 'way'>;

interface PlaceElsewhere extends Placed {
  readonly by: Point;
}

/** Worked out from the new place, not from the way there, so that no error can add up. */
function placeOf(object: BoardObject, before: SceneObject): PlaceElsewhere {
  const { x, y } = object.props;
  const around = viewOf(object).overhang?.(object) ?? 0;
  const box = { ...before.box, x: x - around, y: y - around };
  const by = { x: x - before.object.props.x, y: y - before.object.props.y };
  const isLevel = box.rotation === 0;
  return {
    by,
    box,
    way: before.way,
    rect: isLevel ? { ...before.rect, x: box.x, y: box.y } : outerRectOf(box),
    matrix: isLevel ? [1, 0, 0, 1, x, y] : matrixOf({ ...box, ...grow(box, -around) }),
  };
}

/** How far a way has moved as a whole, null if it runs differently. */
function shiftBetween(before: Way, after: Way): Point | null {
  const [from, to] = [before[0], after[0]];
  if (from?.[0] !== 'M' || to?.[0] !== 'M' || before.length !== after.length) return null;
  const by = { x: to[1] - from[1], y: to[2] - from[2] };
  const isSame = after.every(([kind, ...numbers], index) => {
    const [oldKind, ...old] = before[index] ?? [];
    return (
      kind === oldKind &&
      numbers.every((value, at) => {
        const coordinate = Number(old[at]) + (at % 2 === 0 ? by.x : by.y);
        return Math.abs(value - coordinate) < SAME_WAY;
      })
    );
  });
  return isSame ? by : null;
}
