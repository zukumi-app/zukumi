import {
  changeOnto,
  propsOf,
  withProps,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Rect,
  type TurnedRect,
} from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import type { DrawGroup } from '../kinds/draw-item.ts';
import type * as reshapes from '../kinds/reshapes.ts';
import type { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { createObject, placeAround, topOrder } from './commands.ts';

/** Of things that are not on the board yet. */
const GHOST_OPACITY = 0.5;

/** The object with some other properties. */
export type Change = (before: BoardObject) => BoardObject;

/** What gives objects another size. */
export type Fitting = Pick<typeof reshapes, 'asShown' | 'fittedTo' | 'scaledWith'>;

/** Objects as they would be after a step the person has not confirmed yet. */
export interface Announced {
  /** Objects of the board among them are not shown at their old place meanwhile. */
  readonly places: ReadonlyMap<Id, Rect>;
  readonly groups: readonly DrawGroup[];
}
const NOTHING: Announced = { places: new Map(), groups: [] };

/**
 * Objects as they would be if the gesture ended now. They only exist on this screen, so that
 * cancelling leaves no trace.
 */
export class Previews {
  readonly #scene: Scene;
  readonly #newId: () => Id;
  #offered: { readonly object: BoardObject; readonly from: Point } | null = null;
  readonly #reshaped = new Map<Id, { readonly before: BoardObject; readonly after: BoardObject }>();
  /** How the object being reshaped was shown when the gesture began. */
  #shownBefore: { readonly object: BoardObject; readonly box: TurnedRect } | null = null;
  /** Objects that are scaled together, as they were before. */
  #scaled: readonly SceneObject[] | null = null;
  #ghost: { readonly template: ObjectTemplate; readonly group: DrawGroup } | null = null;
  #objects: readonly BoardObject[] = [];
  /** Null until someone looks. */
  #announced: Announced | null = NOTHING;
  #tried: ReadonlySet<Id> = new Set();
  #erased: Announced = NOTHING;
  /** Both together. Null until someone looks. */
  #shown: Announced | null = null;

  constructor(scene: Scene, newId: () => Id) {
    this.#scene = scene;
    this.#newId = newId;
  }

  /** The new object that is being shown. */
  get offered(): Id | null {
    return this.#offered?.object.id ?? null;
  }

  /** Shows a new object around a point. Returns it with its way from where it first appeared. */
  offer(template: ObjectTemplate, middle: Point): { object: Id; isNew: boolean; by: Point } {
    const at = placeAround(template, middle);
    const isNew = this.#offered === null;
    if (this.#offered === null) {
      const { object } = createObject(template, this.#newId(), at, topOrder(this.#scene));
      this.#offered = { object, from: at };
      this.#scene.override(object.id, object);
    }
    const { object, from } = this.#offered;
    return { object: object.id, isNew, by: { x: at.x - from.x, y: at.y - from.y } };
  }

  /** Shows a new object that is being drawn, from its top left corner. */
  draw(template: ObjectTemplate, corner: Point): void {
    const known = this.#offered?.object;
    const id = known?.id ?? this.#newId();
    const order = known?.props.order ?? topOrder(this.#scene);
    const { object } = createObject(template, id, corner, order);
    this.#offered = { object, from: corner };
    this.#scene.override(id, object);
  }

  /** What a template stands for, around the zero point. It is no part of the board. */
  ghostOf(template: ObjectTemplate): DrawGroup {
    if (this.#ghost?.template !== template) {
      const { object } = createObject(template, 'ghost', placeAround(template, { x: 0, y: 0 }), '');
      this.#ghost = { template, group: this.#ghostly(object) };
    }
    return this.#ghost.group;
  }

  /** Shows objects that wait for a confirmation. An empty list takes them away. */
  announce(objects: readonly BoardObject[]): void {
    this.#objects = objects;
    this.#announced = objects.length === 0 ? NOTHING : null;
    this.#shown = null;
  }

  /** Shows objects of the document with other properties. Those left out look as before again. */
  tryOut(operations: readonly Operation[], document: Pick<DocumentView, 'get'>): void {
    const changed = operations.flatMap((operation) => {
      const object = document.get(operation.object);
      return operation.op === 'set' && object !== undefined
        ? [withProps(object, operation.props)]
        : [];
    });
    const ids = new Set(changed.map(({ id }) => id));
    for (const id of this.#tried) if (!ids.has(id)) this.#scene.override(id, null);
    this.#tried = ids;
    this.#scene.overrideAll(changed);
  }

  /** Texts break differently now. */
  drawAgain(): void {
    this.#ghost = null;
    this.announce(this.#objects);
  }

  /** Shows what an eraser leaves of the objects. Without any it ends. */
  erase(objects: Iterable<Id>, remains: readonly BoardObject[]): void {
    const groups = remains.map((object) => this.#scene.drawingOf(object));
    const places = new Map(
      [...objects].flatMap((id) => {
        const rect = this.#scene.get(id)?.rect;
        return rect === undefined ? [] : [[id, rect] as const];
      }),
    );
    this.#erased = places.size === 0 ? NOTHING : { places, groups };
    this.#shown = null;
  }

  /** Everything that is not on the board like this yet. */
  get announced(): Announced {
    this.#shown ??= together(this.#waiting, this.#erased);
    return this.#shown;
  }

  get #waiting(): Announced {
    if (this.#announced === null) {
      const groups = this.#objects.map((object) => this.#ghostly(object));
      const places = new Map(groups.map(({ object, bounds }) => [object, bounds]));
      this.#announced = { groups, places };
    }
    return this.#announced;
  }

  /** Takes the new object away again. Returns what it was and where it first appeared. */
  withdraw(): { object: Id; from: Point } | null {
    const offered = this.#offered;
    if (offered === null) return null;
    this.#offered = null;
    this.#scene.override(offered.object.id, null);
    return { object: offered.object.id, from: offered.from };
  }

  #ghostly(object: BoardObject): DrawGroup {
    const isNote = object.kind === 'note';
    // Nobody has made this note yet.
    const shown = isNote ? { ...object, props: { ...object.props, author: null } } : object;
    const drawing = this.#scene.drawingOf(shown);
    return { ...drawing, opacity: drawing.opacity * GHOST_OPACITY };
  }

  reshape(
    id: Id,
    box: TurnedRect,
    { asShown, fittedTo }: Pick<Fitting, 'asShown' | 'fittedTo'>,
  ): void {
    const before = this.#before(id);
    const entry = this.#scene.get(id);
    if (before === undefined || entry === undefined) return;
    this.#shownBefore ??= {
      object: asShown(entry.object, this.#scene.surroundingsOf(entry).sizeOf),
      box: entry.box,
    };
    const shown = this.#shownBefore;
    const chosen = chosenBox(before, box, shown.box);
    this.change(id, (object) => fittedTo(object, chosen, shown));
    const isUpperEdgeTaken = box.y !== shown.box.y && box.rotation === 0;
    const missing = isUpperEdgeTaken ? this.#shownHeight(id) - box.height : 0;
    // The lower edge stays then, also if the text needs more room than that.
    if (missing <= 0) return;
    this.change(id, (object) => fittedTo(object, { ...chosen, y: box.y - missing }, shown));
  }

  #shownHeight(id: Id): number {
    return this.#scene.get(id)?.box.height ?? 0;
  }

  /** Shows an object with other properties, for as long as the gesture goes on. */
  change(id: Id, change: Change): void {
    const before = this.#before(id);
    if (before !== undefined) this.#scene.overrideAll([this.#changed(before, change(before))]);
  }

  /** Shows several objects with other properties, and those as before that have none now. */
  changeAll(changes: ReadonlyMap<Id, Change>): void {
    const ids = new Set([...this.#reshaped.keys(), ...changes.keys()]);
    this.#scene.overrideAll(
      [...ids].flatMap((id) => {
        const before = this.#before(id);
        if (before === undefined) return [];
        return this.#changed(before, changes.get(id)?.(before) ?? before);
      }),
    );
  }

  /** Shows objects larger or smaller, with their places in one rectangle brought to another. */
  scale(
    ids: Iterable<Id>,
    { from, to }: { readonly from: Rect; readonly to: Rect },
    { scaledWith }: Pick<Fitting, 'scaledWith'>,
  ): void {
    this.#scaled ??= [...ids].flatMap((id) => this.#scene.get(id) ?? []);
    const factor = to.width / from.width;
    const place = ({ x, y }: Point): Point => ({
      x: to.x + (x - from.x) * factor,
      y: to.y + (y - from.y) * factor,
    });
    this.#scene.overrideAll(
      this.#scaled.map(({ object, box }) =>
        this.#changed(object, scaledWith(object, box, { factor, place })),
      ),
    );
  }

  /** Ends the reshaping. Returns what is to be saved. */
  finishReshape(): Operation[] {
    const reshaped = [...this.#reshaped.values()];
    this.#reshaped.clear();
    this.#shownBefore = null;
    this.#scaled = null;
    for (const { before } of reshaped) this.#scene.override(before.id, null);
    // Whoever locks an object meanwhile wants it to stay as it is, with all that moves along.
    const isLockedMeanwhile = reshaped.some(
      ({ before }) =>
        !before.props.locked && this.#scene.get(before.id)?.object.props.locked === true,
    );
    if (isLockedMeanwhile) return [];
    return reshaped.flatMap(({ before, after }): Operation[] => {
      const known = propsOf(before);
      const now = this.#scene.get(before.id)?.object;
      const current = now === undefined ? known : propsOf(now);
      const changed = Object.entries(propsOf(after)).filter(
        ([name, value]) =>
          // What somebody else has removed meanwhile stays away.
          (current[name] !== null || known[name] === null) &&
          known[name] !== value &&
          JSON.stringify(known[name]) !== JSON.stringify(value),
      );
      if (changed.length === 0) return [];
      const props = Object.fromEntries(changed);
      // Others may have changed the same row or column in another way since the gesture began.
      const onto = now === undefined ? props : changeOnto(now, before, props);
      return [{ op: 'set', object: before.id, props: onto }];
    });
  }

  /** The object as it was when the gesture began. */
  #before(id: Id): BoardObject | undefined {
    return this.#reshaped.get(id)?.before ?? this.#scene.get(id)?.object;
  }

  #changed(before: BoardObject, after: BoardObject): BoardObject {
    this.#reshaped.set(before.id, { before, after });
    return after;
  }
}

/** A height that only follows from the text is not one the person has chosen. */
function chosenBox(before: BoardObject, box: TurnedRect, from: TurnedRect): TurnedRect {
  const isChosen = before.kind !== 'shape' || box.height !== from.height;
  return isChosen ? box : { ...box, height: before.props.height };
}

function together(one: Announced, other: Announced): Announced {
  if (one === NOTHING) return other;
  if (other === NOTHING) return one;
  return {
    places: new Map([...one.places, ...other.places]),
    groups: [...one.groups, ...other.groups],
  };
}
