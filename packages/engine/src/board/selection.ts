import type { Id, Rect } from '@zukumi/model';
import type { EngineState } from '../contract.ts';
import { centerOf, contains } from '../geometry.ts';
import { inReadingOrder, type Placed } from '../scene/reading-order.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Scene } from '../scene/scene.ts';

/** What is selected, and where the focus is. The focus moves without selecting anything. */
export class Selection {
  ids: readonly Id[] = [];
  by: EngineState['selectedBy'] = 'program';
  focus: Id | null = null;
  /** Only the keyboard makes the focus visible. */
  isFocusShown = false;
  /** Where the focus was seen last. The walk goes on from there once its object is gone. */
  #lastPlace: Placed | null = null;
  readonly #scene: Scene;
  readonly #isApart: (id: Id) => boolean;

  constructor(scene: Scene, isApart: (id: Id) => boolean = () => false) {
    this.#scene = scene;
    this.#isApart = isApart;
  }

  /** The focus where it is visible. */
  get shownFocus(): Id | null {
    return this.isFocusShown ? this.focus : null;
  }

  has(id: Id): boolean {
    return this.ids.includes(id);
  }

  set(ids: readonly Id[], by: EngineState['selectedBy']): void {
    // Those that are selected already exist. Asking for each would make the scene catch up at once.
    const isAgain = ids.length === this.ids.length && ids.every((id, at) => id === this.ids[at]);
    const known = this.#unmixed(isAgain ? ids : ids.filter((id) => this.#exists(id)));
    this.by = by;
    const isSame =
      known.length === this.ids.length && known.every((id, index) => id === this.ids[index]);
    if (isSame) return;
    this.ids = known;
    if (by === 'keyboard') return;
    this.focus = known.at(-1) ?? this.focus;
    this.#rememberPlace();
    this.isFocusShown = false;
  }

  /** Something other than the board has moved the focus there. */
  follow(focus: Id): void {
    this.focus = focus;
    this.#rememberPlace();
    this.isFocusShown = true;
  }

  /** Selects the object in focus or takes it out again, alone or together with the others. */
  toggleFocus(keepOthers: boolean): void {
    const { focus } = this;
    if (focus === null) return;
    const others = keepOthers ? this.ids.filter((id) => id !== focus) : [];
    this.set(this.has(focus) ? others : [...others, focus], 'keyboard');
    this.isFocusShown = true;
  }

  /** Walks through the board in reading order. Returns the next object, or null at its end. */
  moveFocus(
    step: 1 | -1,
    visible: Rect,
    isUncovered: (place: Rect) => boolean = () => true,
  ): Id | null {
    const seen: Placed[] = this.#scene.selectable
      .filter(({ rect }) => isUncovered(rect))
      .map(placeOf);
    const gone = this.#placeOfGone(visible);
    const ordered = inReadingOrder(gone === null ? seen : [...seen, gone]);
    const from = gone?.id ?? this.focus;
    const index = ordered.findIndex(({ id }) => id === from);
    const next = ordered[index === -1 ? firstWithin(visible, ordered, step) : index + step];
    if (next === undefined) return null;
    this.focus = next.id;
    this.#rememberPlace();
    this.isFocusShown = true;
    return next.id;
  }

  forgetMissing(): void {
    if (!this.ids.every((id) => this.#exists(id))) {
      this.ids = this.ids.filter((id) => this.#exists(id));
    }
    if (this.focus !== null && !this.#exists(this.focus)) this.focus = null;
    this.#rememberPlace();
  }

  /** What the person no longer sees is neither selected nor in focus. */
  leaveOut(isUncovered: (place: Rect) => boolean): void {
    const isSeen = (id: Id): boolean => {
      const entry = this.#scene.get(id);
      return entry !== undefined && isUncovered(entry.rect);
    };
    if (!this.ids.every(isSeen)) this.ids = this.ids.filter(isSeen);
    if (this.focus !== null && !isSeen(this.focus)) this.focus = null;
  }

  #rememberPlace(): void {
    const entry = this.focus === null ? undefined : this.#scene.get(this.focus);
    if (entry !== undefined) this.#lastPlace = placeOf(entry);
  }

  /** Only as long as the person still looks there. */
  #placeOfGone(visible: Rect): Placed | null {
    const place = this.#lastPlace;
    if (this.focus !== null || place === null || this.#exists(place.id)) return null;
    return contains(visible, centerOf(place.rect)) ? place : null;
  }

  /**
   * What everybody sees is never selected together with what only this person sees, because changing
   * both at once would bring one in line with the other.
   */
  #unmixed(ids: readonly Id[]): readonly Id[] {
    const open = ids.filter((id) => !this.#isApart(id));
    return open.length === 0 ? ids : open;
  }

  #exists(id: Id): boolean {
    return this.#scene.get(id) !== undefined;
  }
}

function placeOf({ object: { id, props }, rect }: SceneObject): Placed {
  return { id, rect, parent: props.parent };
}

/** Without a focus yet, the walk begins where the person is looking. */
function firstWithin(
  visible: Rect,
  ordered: readonly { readonly rect: Rect }[],
  step: 1 | -1,
): number {
  const isVisible = ({ rect }: { readonly rect: Rect }): boolean =>
    contains(visible, centerOf(rect));
  const index = step === 1 ? ordered.findIndex(isVisible) : ordered.findLastIndex(isVisible);
  if (index !== -1) return index;
  return step === 1 ? 0 : ordered.length - 1;
}
