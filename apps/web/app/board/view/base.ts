import type { LaterParts } from '~/loading/use-later-parts';
import type { Desk } from '../desk';
import type { BoardInput, BoardModels, TellPage } from './types';

/** What all parts of the open board share from the start. */
export class BoardBase {
  readonly props: BoardInput;
  readonly emit: TellPage;
  readonly models: BoardModels;
  readonly later: LaterParts;
  desk: Desk | null = null;
  /** What was opened from the list leads back to it. */
  isActingInOutline = false;
  hasDraggedWithSpace = false;

  constructor(props: BoardInput, emit: TellPage, models: BoardModels, later: LaterParts) {
    this.props = props;
    this.emit = emit;
    this.models = models;
    this.later = later;
  }
}
