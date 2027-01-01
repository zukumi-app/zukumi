import { isReadText, type BoardObject, type Id } from '@zukumi/model';
import type { EngineSettings } from '../contract.ts';
import type { TextPart } from '../kinds/kind-view.ts';
import { areLaterPartsHere } from '../later/index.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { objectOf, type MirroredObject, type MirrorLook } from './mirror.ts';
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

  /** A key must not change what another slide covers. */
  follow({ slide: before }: Pick<EngineSettings, 'slide'>): void {
    const { scene, selection, settings } = this.#board;
    if (settings.slide !== before) selection.leaveOut(uncovered(scene, settings.slide));
  }

  forgetMissing(): void {
    this.#board.selection.forgetMissing();
    leaveSlideGone(this.#board);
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
    const { labels, boardLanguage: language, readings } = this.#board.settings;
    return {
      labels,
      language,
      toScreen: (rect) => this.#board.viewport.rectToScreen(rect),
      partsOf: (object) => partsShown(object, readings),
    };
  }

  #updateMirror(): void {
    const { slide } = this.#board.settings;
    const isUncovered = uncovered(this.#board.scene, slide);
    const focus = this.#mirrored(this.#board.selection.focus);
    const isFocusCovered = focus !== null && !isUncovered(focus.rect);
    // The focus would be lost together with its element.
    if ((isFocusCovered || focus === null) && this.#isAtObject) this.#focusMirror(null, false);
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

  get #isAtObject(): boolean {
    const { root } = this.#board;
    const { activeElement } = root.ownerDocument;
    return root.contains(activeElement) && objectOf(activeElement) !== null;
  }

  #mirrored(id: Id | null): MirroredObject | null {
    const entry = id === null ? undefined : this.#board.scene.get(id);
    return entry === undefined ? null : toMirrored(entry);
  }
}

/** Once the slide itself is gone, nothing on the board is seen any more. */
export function leaveSlideGone({
  scene,
  selection,
  settings: { slide = null },
}: Pick<BoardParts, 'scene' | 'selection'> & {
  readonly settings: Pick<EngineSettings, 'slide'>;
}): void {
  if (slide !== null && scene.get(slide) === undefined) selection.leaveOut(() => false);
}

/** Null while people see the characters of the text. */
export function partsShown(
  object: BoardObject,
  readings: EngineSettings['readings'],
): readonly TextPart[] | null {
  if (!isReadText(object) || !areLaterPartsHere()) return null;
  const reading = readings?.get(object.id);
  return reading === undefined || reading.isOutdated === true ? null : reading.parts;
}

export function toMirrored({ object, rect }: SceneObject): MirroredObject {
  return { id: object.id, object, rect, parent: object.props.parent };
}
