import { withContent, type Id, type Point, type Rect } from '@zukumi/model';
import { moved, union } from '../geometry.ts';
import { factorsOf } from '../kinds/reshaping.ts';
import type { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Scalable } from '../tools/tool.ts';
import type { Unit } from '../arrange/units.ts';
import { arrangeableOf, movableUnits } from './movable-units.ts';
import { openLevels } from './grouping.ts';
import type { Held } from './hand.ts';
import type { ForeignMove } from './others.ts';
import type { Selection } from './selection.ts';

interface Parts {
  /** Around what is in the hand, before it was taken. */
  readonly carried: Rect | null;
  readonly resting: Rect | null;
}

/**
 * What follows from all selected objects together. Everything on the board can be selected, so it is
 * only worked out again when the selection or the board has changed, not with every pointer event.
 */
export class SelectionSummary {
  readonly #scene: Scene;
  readonly #selection: Selection;
  #scalable: { readonly causes: readonly unknown[]; readonly value: Scalable | null } | null = null;
  #units: { readonly causes: readonly unknown[]; readonly value: readonly Unit[] } | null = null;
  #parts: { readonly causes: readonly unknown[]; readonly value: Parts } | null = null;

  constructor(scene: Scene, selection: Selection) {
    this.#scene = scene;
    this.#selection = selection;
  }

  /** Several objects that can be made larger or smaller together. */
  get scalable(): Scalable | null {
    const causes = [this.#selection.ids, this.#scene.revision];
    if (!isSame(causes, this.#scalable?.causes)) {
      this.#scalable = { causes, value: scalableOf(this.#entries, this.#scene) };
    }
    return this.#scalable?.value ?? null;
  }

  /** What can be put somewhere else, each as one: objects, groups and frames with their content. */
  get units(): readonly Unit[] {
    const causes = [this.#selection.ids, this.#scene.revision];
    if (this.#units === null || !isSame(causes, this.#units.causes)) {
      const opened = openLevels(new Set(this.#selection.ids), this.#scene);
      const value = movableUnits(this.#entries.map(arrangeableOf), this.#scene, opened);
      this.#units = { causes, value };
    }
    return this.#units.value;
  }

  /** Around the selected objects where they are shown right now. */
  bounds(held: Held | null, carriedBy: Point, foreign: readonly ForeignMove[]): Rect | null {
    const { ids } = this.#selection;
    const inHand = held === null || held.copies ? null : held.objects;
    const isMovedByOthers = foreign.some(({ objects }) => ids.some((id) => objects.has(id)));
    if (isMovedByOthers) {
      const offsetOf = (id: Id): Point | undefined =>
        inHand?.has(id) === true
          ? carriedBy
          : foreign.find(({ objects }) => objects.has(id))?.offset;
      return union(
        this.#entries.map(({ object, rect }) => {
          const offset = offsetOf(object.id);
          return offset === undefined ? rect : moved(rect, offset);
        }),
      );
    }
    const { carried, resting } = this.#partsFor(inHand);
    return union([
      ...(carried === null ? [] : [moved(carried, carriedBy)]),
      ...(resting === null ? [] : [resting]),
    ]);
  }

  #partsFor(inHand: ReadonlySet<Id> | null): Parts {
    const causes = [this.#selection.ids, this.#scene.revision, inHand];
    if (this.#parts === null || !isSame(causes, this.#parts.causes)) {
      const rectsOf = (isCarried: boolean): Rect[] =>
        this.#entries.flatMap(({ object, rect }) =>
          (inHand?.has(object.id) === true) === isCarried ? rect : [],
        );
      const value = { carried: union(rectsOf(true)), resting: union(rectsOf(false)) };
      this.#parts = { causes, value };
    }
    return this.#parts.value;
  }

  get #entries(): SceneObject[] {
    return this.#selection.ids.flatMap((id) => this.#scene.get(id) ?? []);
  }
}

function isSame(causes: readonly unknown[], before: readonly unknown[] | undefined): boolean {
  return before !== undefined && causes.every((cause, index) => cause === before[index]);
}

function scalableOf(selected: readonly SceneObject[], scene: Scene): Scalable | null {
  if (selected.length < 2) return null;
  const entries = selected.filter(
    ({ object }) => object.kind !== 'connector' && !scene.isAnchored(object),
  );
  const rect = union(entries.map((entry) => entry.rect));
  if (entries.length < 2 || rect === null) return null;
  // With kinds of a fixed size alone, only the gaps between them would change.
  if (factorsFor(entries).most === Infinity) return null;
  return { rect, ...factorsFor(withWhatTheyHold(entries, scene)) };
}

function factorsFor(entries: readonly SceneObject[]): Pick<Scalable, 'least' | 'most'> {
  const factors = entries.map(({ object, box }) => factorsOf(object, box));
  return {
    least: Math.max(...factors.map(({ least }) => least)),
    most: Math.min(...factors.map(({ most }) => most)),
  };
}

/** Everything that is scaled along. */
function withWhatTheyHold(entries: readonly SceneObject[], scene: Scene): SceneObject[] {
  if (scene.view === null) return [...entries];
  const ids = withContent(
    entries.map(({ object }) => object.id),
    scene.view,
  );
  return [...ids]
    .flatMap((id) => scene.get(id) ?? [])
    .filter(({ object }) => object.kind !== 'connector');
}
