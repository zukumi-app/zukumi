import { outerRectOf, type Id, type Rect, type SearchHit } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import type { Fit } from '../camera/view.ts';
import { centerOf, transformed, union } from '../geometry.ts';
import type { Mark } from '../render/encode.ts';
import type { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';

type FrameMark = Extract<Mark, { type: 'frame' }>;
/** Around characters that can stand at an angle within their object. */
type TextRect = Rect & { readonly rotation: number };
/** What frames have in common, and where they stand. */
type Place = Pick<FrameMark, 'rect' | 'turn'>;

const LOOK = { type: 'frame', gap: 1, between: 'canvas' } as const;
const FOUND = { ...LOOK, color: 'selection', width: 1 } as const;
/** Differs in width as well, not only in colour. */
const CURRENT = { ...LOOK, color: 'ink', width: 3 } as const;

/** Frames around everything a search has found, and a stronger one around the current hit. */
export class Hits {
  #hits: readonly SearchHit[] = [];
  #current: SearchHit | null = null;
  /** Laying out and measuring takes too long to do it again for every hit in every frame. */
  readonly #known = new WeakMap<SceneObject, Map<SearchHit, readonly Place[]>>();
  /** Another object with every change. */
  revision: object = {};

  show(hits: readonly SearchHit[], current: number): void {
    this.#hits = hits;
    this.#current = hits[current] ?? null;
    this.revision = {};
  }

  /** Text that nobody has seen yet is not laid out for this. Until then its object has the frame. */
  marks(scene: Scene, shown: (id: Id) => SceneObject | null): Mark[] {
    const entryOf = (id: Id): SceneObject | null => {
      const entry = scene.shownFor(id);
      return entry === undefined ? null : shown(entry.object.id);
    };
    const marks = this.#hits.flatMap((hit): Mark[] => {
      const entry = entryOf(hit.object);
      if (entry === null || hit === this.#current) return [];
      const places = entry.isLaidOut ? this.#placesOf(hit, entry, scene) : [aroundObject(entry)];
      return places.map((place) => ({ ...FOUND, ...place }));
    });
    const entry = this.#current === null ? null : entryOf(this.#current.object);
    if (this.#current === null || entry === null) return marks;
    const places = this.#placesOf(this.#current, entry, scene);
    return [...marks, ...places.map((place) => ({ ...CURRENT, ...place }))];
  }

  #placesOf(hit: SearchHit, entry: SceneObject, scene: Scene): readonly Place[] {
    const known = this.#known.get(entry) ?? new Map<SearchHit, readonly Place[]>();
    this.#known.set(entry, known);
    const places = known.get(hit) ?? placesOf(hit, entry, scene);
    known.set(hit, places);
    return places;
  }
}

/** Lower lines are hard to read, and smaller objects hard to find. In CSS pixels. */
const LOWEST_LINE = 12;
const COMFORTABLE_LINE = 20;
const SMALLEST_OBJECT = 32;
const MARGIN = 90;

/** The way the camera looks at a hit. */
export interface HitView {
  readonly rect: Rect;
  /** Null if it can be made out at the present zoom. Otherwise the view comes closer. */
  readonly fit: Fit | null;
}

export function viewOfHit(hit: SearchHit, entry: SceneObject, scene: Scene, zoom: number): HitView {
  const rects = wordsOf(hit, entry, scene);
  const [line] = rects;
  if (line === undefined) {
    const { rect } = entry;
    const isSmall = zoom < fullSize && Math.max(rect.width, rect.height) * zoom < SMALLEST_OBJECT;
    return { rect, fit: isSmall ? { margin: MARGIN, maxZoom: fullSize } : null };
  }
  const rect = union(
    rects.map((each) =>
      outerRectOf({
        ...onBoard(each, entry).rect,
        rotation: entry.box.rotation + each.rotation,
        turnsAround: 'center',
      }),
    ),
  );
  const isSmall = line.height * zoom < LOWEST_LINE;
  return {
    rect: rect ?? entry.rect,
    fit: isSmall ? { margin: MARGIN, maxZoom: COMFORTABLE_LINE / line.height } : null,
  };
}

/** Where the found characters stand. Nowhere if another object stands for the one that has them. */
function wordsOf(hit: SearchHit, entry: SceneObject, scene: Scene): readonly TextRect[] {
  if (hit.place === null || entry.object.id !== hit.object) return [];
  return scene.placesOf(entry, hit.place.field, hit.place);
}

/** The found characters, or the whole object if they are not visible in it. */
function placesOf(hit: SearchHit, entry: SceneObject, scene: Scene): Place[] {
  const rects = wordsOf(hit, entry, scene);
  if (rects.length === 0) return [aroundObject(entry)];
  return rects.map((rect) => onBoard(rect, entry));
}

function aroundObject({ rect, box }: SceneObject): Place {
  return around(centerOf(rect), box, box.rotation);
}

function onBoard(rect: TextRect, { matrix, box }: SceneObject): Place {
  return around(transformed(matrix, centerOf(rect)), rect, box.rotation + rect.rotation);
}

/** Frames turn around their middle. */
function around(
  middle: { readonly x: number; readonly y: number },
  { width, height }: Pick<Rect, 'width' | 'height'>,
  degrees: number,
): Place {
  return {
    rect: { x: middle.x - width / 2, y: middle.y - height / 2, width, height },
    turn: (degrees * Math.PI) / 180,
  };
}
