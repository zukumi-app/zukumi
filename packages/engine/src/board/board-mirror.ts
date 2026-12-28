import type { Id } from '@zukumi/model';
import type { SceneObject } from '../scene/scene-object.ts';
import type { MirroredObject, MirrorLook } from './mirror.ts';
import { uncovered } from './uncovered.ts';
import type { BoardParts } from './board-parts.ts';

const MIRROR_DELAY = 150;

/** Keeps the objects in the page that screen readers go through. */
export class BoardMirror {
  readonly #board: BoardParts;
  #mirrorTimer = 0;

  constructor(board: BoardParts) {
    this.#board = board;
  }

  focus(): void {
    const { focus } = this.#board.selection;
    const isSelected = focus !== null && this.#board.selection.has(focus);
    this.#focusMirror(this.#mirrored(focus), isSelected);
  }

  destroy(): void {
    clearTimeout(this.#mirrorTimer);
  }

  schedule(): void {
    if (this.#mirrorTimer !== 0) return;
    this.#mirrorTimer = this.#board.window.setTimeout(() => {
      this.#mirrorTimer = 0;
      if (this.#board.interaction.isActive) this.schedule();
      else this.#updateMirror();
    }, MIRROR_DELAY);
  }

  #focusMirror(entry: MirroredObject | null, isSelected: boolean): void {
    this.#board.mirror.focus(entry, isSelected, this.#mirrorLook);
  }

  get #mirrorLook(): MirrorLook {
    const { labels } = this.#board.settings;
    return { labels, toScreen: (rect) => this.#board.viewport.rectToScreen(rect) };
  }

  #updateMirror(): void {
    const { slide } = this.#board.settings;
    const isUncovered = uncovered(this.#board.scene, slide);
    const focus = this.#mirrored(this.#board.selection.focus);
    const isFocusCovered = focus !== null && !isUncovered(focus.rect);
    // The focus would be lost together with its element.
    if (isFocusCovered && this.#board.root.contains(this.#board.root.ownerDocument.activeElement)) {
      this.#focusMirror(null, false);
    }
    this.#board.mirror.update(
      this.#board.scene
        .within(this.#board.viewport.camera.visible)
        .filter(
          ({ object, rect }) =>
            isUncovered(rect) && this.#board.scene.closedStackOf(object) === null,
        )
        .map(toMirrored),
      isFocusCovered ? null : focus,
      new Set(this.#board.selection.ids),
      this.#mirrorLook,
    );
  }

  #mirrored(id: Id | null): MirroredObject | null {
    const entry = id === null ? undefined : this.#board.scene.get(id);
    return entry === undefined ? null : toMirrored(entry);
  }
}

export function toMirrored({ object, rect }: SceneObject): MirroredObject {
  return { id: object.id, object, rect, parent: object.props.parent };
}
