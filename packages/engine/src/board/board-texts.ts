import type { BoardObject, Id } from '@zukumi/model';
import type { SceneObject } from '../scene/scene-object.ts';
import {
  containsItalic,
  createBrowserMeasure,
  createWordSplitter,
  loadBoardFont,
} from '../text/index.ts';
import type { BoardParts } from './board-parts.ts';

/** The same for laying out texts anew because of another font or screen. */
const RENEWING_BUDGET = 12;

/** Fonts and words of a board, as the person wants to read them. */
export class BoardTexts {
  readonly #board: BoardParts;
  #isFontReady = false;
  #isItalicRequested = false;
  /** Objects whose names are shown on hovering. */
  #named: readonly Id[] = [];

  constructor(board: BoardParts) {
    this.#board = board;
  }

  /** Returns whether some visible texts still have to be laid out. */
  layOut(visible: readonly SceneObject[], budget: number): boolean {
    if (!this.#isFontReady) return false;
    const { scene } = this.#board;
    const start = performance.now();
    return visible.some((entry) => scene.layOut(entry) && performance.now() - start > budget);
  }

  setCaptionTools(): void {
    const { boardLanguage, labels, authors, figures } = this.#board.settings;
    this.#board.scene.setCaptionTools({
      language: boardLanguage,
      personName: (account) => labels.personName?.(account) ?? null,
      figureOf: (person) => figures?.get(person) ?? null,
      noteAuthor: (note, account) => {
        if (authors === undefined || authors.display === 'never') return null;
        const isShown = authors.display === 'always' || this.#named.includes(note);
        return isShown ? (authors.names.get(account) ?? null) : null;
      },
    });
  }

  /** Names shown on hovering follow what the person points at. */
  followPointed(): void {
    const named = this.#board.interaction.pointedAt;
    const before = this.#named;
    if (named.length === before.length && named.every((id, at) => id === before[at])) return;
    this.#named = named;
    if (this.#board.settings.authors?.display !== 'on_hover') return;
    this.#board.scene.refreshCaptions([...before, ...named]);
  }

  async prepare(): Promise<void> {
    try {
      await loadBoardFont(this.#board.window.document);
    } catch (error) {
      // Another font is better than no text.
      reportError(error);
    }
    if (this.#board.stop.signal.aborted) return;
    this.#isFontReady = true;
    this.setTextTools();
  }

  /** Until the files are there, another font stands in, and then all texts are laid out anew. */
  async #loadItalic(): Promise<void> {
    try {
      await loadBoardFont(this.#board.window.document, 'italic');
    } catch (error) {
      reportError(error);
      return;
    }
    if (!this.#board.stop.signal.aborted) this.setTextTools(({ texts }) => containsItalic(texts));
  }

  /** Texts that look the same with the new tools do not have to be laid out again. */
  setTextTools(isAffected?: (object: BoardObject) => boolean): void {
    if (!this.#isFontReady || !this.#board.graphics.hasText) return;
    const { boardLanguage, hyphenate } = this.#board.settings;
    const measure = createBrowserMeasure(
      this.#board.probe,
      this.#board.viewport.pixelRatio,
      boardLanguage,
    );
    this.#board.graphics.setMeasure(measure);
    const tools = {
      measure,
      splitWord: createWordSplitter(boardLanguage, hyphenate),
      onItalic: () => {
        if (this.#isItalicRequested) return;
        this.#isItalicRequested = true;
        void this.#loadItalic();
      },
    };
    this.#board.scene.replaceTextTools(tools, isAffected);
    this.#board.scene.renewTexts(RENEWING_BUDGET, this.#board.viewport.camera.visible);
    this.#board.previews.drawAgain();
    this.#board.request();
  }
}
