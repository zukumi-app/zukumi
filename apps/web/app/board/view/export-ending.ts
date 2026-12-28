import type { Rect } from '@zukumi/model';
import type { BoardCore } from './core';

export interface BoardExportEndingPart {
  readonly endDrawing: (area: Rect | null) => void;
  readonly endExport: () => void;
  readonly leaveForSettings: () => void;
}

/** Leaves the dialog for saving the board as a file. */
export function useBoardExportEnding(core: BoardCore): BoardExportEndingPart {
  const { emit } = core;

  /** Back to the dialog as it was, with or without a box. */
  function endDrawing(area: Rect | null): void {
    core.exports.isDrawingArea.value = false;
    core.exports.exportArea.value = area;
    core.exports.exportStart.value = 'last';
  }

  function endExport(): void {
    core.models.exporting.value = null;
    core.exports.exportStart.value = 'board';
    core.exports.exportArea.value = null;
  }

  function leaveForSettings(): void {
    endExport();
    emit('settings');
  }

  return { endDrawing, endExport, leaveForSettings };
}
