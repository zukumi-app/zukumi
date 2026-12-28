import type { Rect } from '@zukumi/model';
import type { ExportPurpose, ExportStart } from '~/exporting/choices';
import { showNotice } from '~/notice/notices';
import type { BoardCore } from './core';

export interface BoardExportsPart {
  readonly openExport: (purpose: ExportPurpose, choice: ExportStart) => void;
  readonly isAreaOpen: ComputedRef<boolean>;
  readonly isDrawingArea: ShallowRef<boolean>;
  readonly exportStart: ShallowRef<ExportStart>;
  readonly exportArea: ShallowRef<Rect | null>;
}

/** Saving the board as a file. */
export function useBoardExports(core: BoardCore): BoardExportsPart {
  /** The menu of the board opens the dialog from outside, and then means the board. */
  const exportStart = shallowRef<ExportStart>('board');

  /** While the person draws a box on the board, the dialog makes way. */
  const isDrawingArea = shallowRef(false);
  const exportArea = shallowRef<Rect | null>(null);
  const isAreaOpen = computed(
    () =>
      core.models.exporting.value !== null &&
      isDrawingArea.value &&
      core.commands.commandContext.value.mayExport,
  );

  function openExport(purpose: ExportPurpose, choice: ExportStart): void {
    if (!core.commands.commandContext.value.mayExport) {
      showNotice({
        text: core.tellers.text(purpose === 'save' ? 'board.exportRefused' : 'board.printRefused'),
      });
      return;
    }
    // What is being written goes into the file as well.
    core.writing.writing.end();
    exportStart.value = choice;
    core.models.exporting.value = purpose;
  }

  return {
    openExport,
    isAreaOpen,
    isDrawingArea,
    exportStart,
    exportArea,
  };
}

export interface BoardFrameListPart {
  readonly attachMap: (canvas: HTMLCanvasElement) => () => void;
}

/** The map. */
export function useBoardFrameList(core: BoardCore): BoardFrameListPart {
  function attachMap(canvas: HTMLCanvasElement): () => void {
    return core.desk?.engine.attachMinimap(canvas) ?? (() => undefined);
  }

  return { attachMap };
}
