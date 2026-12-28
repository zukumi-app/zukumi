import type { LaterParts } from '~/loading/use-later-parts';

/** What all parts of the page share from the start. */
export class PageBase {
  readonly later: LaterParts;
  /** Without its view, nothing on the page can hold anything unsaved. */
  isViewMissing = false;

  constructor(later: LaterParts) {
    this.later = later;
  }
}
