import type { BoardObject, Id, Operation, Point, Rect, TurnedRect } from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { propsFor, propsScaled } from '../kinds/reshaping.ts';
import type { Scene, SceneObject } from '../scene/scene.ts';
import { createObject, placeAround, rounded, topOrder } from './commands.ts';

/** Of things that are not on the board yet. */
const GHOST_OPACITY = 0.5;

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
  readonly #reshaped = new Map<Id, { readonly before: BoardObject; readonly props: Changes }>();
  /** How large the object being reshaped was shown when the gesture began. */
  #shownBefore: TurnedRect | null = null;
  /** Objects that are scaled together, as they were before. */
  #scaled: readonly SceneObject[] | null = null;
  #ghost: { readonly template: ObjectTemplate; readonly group: DrawGroup } | null = null;
  #objects: readonly BoardObject[] = [];
  /** Null until someone looks. */
  #announced: Announced | null = NOTHING;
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

  reshape(id: Id, box: TurnedRect): void {
    const before = this.#before(id);
    const from = (this.#shownBefore ??= this.#scene.get(id)?.box ?? null);
    if (before === undefined || from === null) return;
    // A height that only follows from the text is not one the person has chosen.
    const isChosen = before.kind !== 'shape' || box.height !== from.height;
    const chosen = isChosen ? box : { ...box, height: before.props.height };
    this.change(id, propsFor(before, chosen));
    const missing = (this.#scene.get(id)?.box.height ?? 0) - box.height;
    // With the upper edge taken, the lower one stays, also if the text needs more room than that.
    if (missing > 0 && box.y !== from.y && box.rotation === 0) {
      this.change(id, propsFor(before, { ...chosen, y: box.y - missing }));
    }
  }

  /** Shows an object with other properties, for as long as the gesture goes on. */
  change(id: Id, props: Changes): void {
    const before = this.#before(id);
    if (before !== undefined) this.#scene.overrideAll([this.#changed(before, props)]);
  }

  /** Shows several objects with other properties, and those as before that have none now. */
  changeAll(changes: ReadonlyMap<Id, Changes>): void {
    const ids = new Set([...this.#reshaped.keys(), ...changes.keys()]);
    this.#scene.overrideAll(
      [...ids].flatMap((id) => {
        const before = this.#before(id);
        return before === undefined ? [] : this.#changed(before, changes.get(id) ?? {});
      }),
    );
  }

  /** Shows objects larger or smaller, with their places in one rectangle brought to another. */
  scale(ids: Iterable<Id>, from: Rect, to: Rect): void {
    this.#scaled ??= [...ids].flatMap((id) => this.#scene.get(id) ?? []);
    const factor = to.width / from.width;
    const place = ({ x, y }: Point): Point => ({
      x: to.x + (x - from.x) * factor,
      y: to.y + (y - from.y) * factor,
    });
    this.#scene.overrideAll(
      this.#scaled.map(({ object, box }) =>
        this.#changed(object, propsScaled(object, box, { factor, place })),
      ),
    );
  }

  /** Ends the reshaping. Returns what is to be saved. */
  finishReshape(): Operation[] {
    const reshaped = [...this.#reshaped.values()];
    this.#reshaped.clear();
    this.#shownBefore = null;
    this.#scaled = null;
    return reshaped.flatMap(({ before, props }): Operation[] => {
      this.#scene.override(before.id, null);
      const known: Readonly<Record<string, unknown>> = { ...before.props };
      const changed = Object.entries(props).filter(
        ([name, value]) => JSON.stringify(known[name]) !== JSON.stringify(value),
      );
      if (changed.length === 0) return [];
      return [{ op: 'set', object: before.id, props: Object.fromEntries(changed) }];
    });
  }

  /** The object as it was when the gesture began. */
  #before(id: Id): BoardObject | undefined {
    return this.#reshaped.get(id)?.before ?? this.#scene.get(id)?.object;
  }

  #changed(before: BoardObject, wanted: Changes): BoardObject {
    const props = Object.fromEntries(
      Object.entries(wanted).map(([name, value]) => [name, saved(name, value)] as const),
    );
    this.#reshaped.set(before.id, { before, props });
    // The properties were made for this very kind, which the compiler cannot see.
    return { ...before, props: { ...before.props, ...props } } as BoardObject;
  }
}

function together(one: Announced, other: Announced): Announced {
  if (one === NOTHING) return other;
  if (other === NOTHING) return one;
  return {
    places: new Map([...one.places, ...other.places]),
    groups: [...one.groups, ...other.groups],
  };
}

type Changes = Readonly<Record<string, unknown>>;

/** Just below a full turn, rounding would leave the range of angles. */
function saved(name: string, value: unknown): unknown {
  if (isPlace(value)) return { ...value, x: rounded(value.x), y: rounded(value.y) };
  if (typeof value !== 'number') return value;
  return name === 'rotation' ? rounded(value) % 360 : rounded(value);
}

function isPlace(value: unknown): value is Point {
  return typeof value === 'object' && value !== null && 'x' in value && 'y' in value;
}
