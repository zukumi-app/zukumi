import type { BoardObject, DocumentView, Id, ObjectOf, Point, Rect } from '@zukumi/model';
import type { Scene } from './scene.ts';
import type { SceneObject } from './scene-object.ts';

/** What changes of the board are worked out from. */
export type SceneView = Pick<
  Scene,
  | 'get'
  | 'layers'
  | 'within'
  | 'objectAround'
  | 'connectorsAt'
  | 'notesIn'
  | 'topicsBelow'
  | 'isAnchored'
  | 'isFixed'
  | 'isProtected'
  | 'closedStackOf'
  | 'membersOf'
  | 'naturalFontSize'
  | 'surroundingsOf'
  | 'direction'
  | 'revision'
>;

interface Kept {
  readonly causes: readonly unknown[];
  readonly value: readonly SceneObject[];
}

/** Objects that only this person sees. */
export interface Apart {
  has: (object: Id) => boolean;
  /** Whether new notes belong to them. */
  readonly takesNotes: boolean;
}

/**
 * The scene as everybody else knows it. Changes that others get are worked out from it, because
 * everything else would tell them something about what only this person sees.
 */
export class OpenScene implements SceneView {
  readonly #scene: Scene;
  readonly #apart: () => Apart | null;
  /** Asked for with every pointer event. What is apart only changes together with the scene. */
  #layers: Kept = { causes: [], value: [] };

  constructor(scene: Scene, apart: () => Apart | null) {
    this.#scene = scene;
    this.#apart = apart;
  }

  get revision(): Scene['revision'] {
    return this.#scene.revision;
  }

  get layers(): readonly SceneObject[] {
    const { layers } = this.#scene;
    const causes = [layers, this.#scene.revision, this.#apart()];
    if (causes.some((cause, index) => cause !== this.#layers.causes[index])) {
      this.#layers = { causes, value: this.#open(layers) };
    }
    return this.#layers.value;
  }

  get(id: Id): SceneObject | undefined {
    return this.#apart()?.has(id) === true ? undefined : this.#scene.get(id);
  }

  within(area: Rect): SceneObject[] {
    return [...this.#open(this.#scene.within(area))];
  }

  objectAround(point: Point, isWanted: (object: BoardObject) => boolean): SceneObject | null {
    const apart = this.#apart();
    return this.#scene.objectAround(
      point,
      (object) => apart?.has(object.id) !== true && isWanted(object),
    );
  }

  connectorsAt(ids: ReadonlySet<Id>): SceneObject[] {
    return [...this.#open(this.#scene.connectorsAt(ids))];
  }

  notesIn(stack: Id): ObjectOf<'note'>[] {
    const apart = this.#apart();
    return this.#scene.notesIn(stack).filter(({ id }) => apart?.has(id) !== true);
  }

  topicsBelow(id: Id): ReadonlySet<Id> {
    return this.#scene.topicsBelow(id);
  }

  closedStackOf(object: BoardObject): SceneObject | null {
    return this.#scene.closedStackOf(object);
  }

  membersOf(group: Id): readonly Id[] {
    const apart = this.#apart();
    return this.#scene.membersOf(group).filter((id) => apart?.has(id) !== true);
  }

  isAnchored(object: BoardObject): boolean {
    return this.#scene.isAnchored(object);
  }

  isFixed(object: BoardObject): boolean {
    return this.#scene.isFixed(object);
  }

  isProtected(object: BoardObject): boolean {
    return this.#scene.isProtected(object);
  }

  surroundingsOf(entry: SceneObject): ReturnType<Scene['surroundingsOf']> {
    return this.#scene.surroundingsOf(entry);
  }

  get direction(): Scene['direction'] {
    return this.#scene.direction;
  }

  naturalFontSize(note: ObjectOf<'note'> & BoardObject): number | null {
    return this.#scene.naturalFontSize(note);
  }

  #open(entries: readonly SceneObject[]): readonly SceneObject[] {
    const apart = this.#apart();
    return apart === null ? entries : entries.filter(({ object }) => !apart.has(object.id));
  }
}

/** The same for the document. */
export function openDocument(document: DocumentView, apart: Apart | null): DocumentView {
  if (apart === null) return document;
  const ids = [...document.ids()].filter((id) => !apart.has(id));
  return {
    size: ids.length,
    get: (id) => (apart.has(id) ? undefined : document.get(id)),
    ids: () => ids,
  };
}
