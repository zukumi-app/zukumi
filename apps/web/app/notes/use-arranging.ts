import type { BoardObject, Id, ObjectOf, Rect } from '@zukumi/model';
import { computed, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { Arranging, ArrangingBoard } from './arranging';
import type { Note, TitledColumn } from './column-plan';

export type ArrangeMode = 'sort' | 'deal';

export interface ArrangeSurroundings {
  board: () => Board | null;
  readonly movable: Readonly<Ref<readonly BoardObject[]>>;
  mayEdit: () => boolean;
}

export type Board = ArrangingBoard & BoundsOfObjects;

interface BoundsOfObjects {
  readonly engine: { bounds: (id: Id) => Rect | null; focus: () => void };
}

const loadTools = () => import('./arranging-tools');
interface Ready {
  readonly tools: Awaited<ReturnType<typeof loadTools>>;
  readonly arranging: Arranging;
}

interface ArrangingPanel {
  mode: Readonly<ShallowRef<ArrangeMode | null>>;
  /** The notes the open panel is about. Later changes of the selection do not matter to it. */
  notes: Readonly<ShallowRef<readonly Note[]>>;
  canArrange: ComputedRef<boolean>;
  open: (mode: ArrangeMode) => void;
  showColumns: (columns: readonly TitledColumn[]) => void;
  showDeal: (dealt: ReadonlyMap<ObjectOf<'frame'>, readonly Id[]>) => void;
  confirm: () => Promise<void>;
  close: () => void;
}

/** Puts several notes in order or deals them, always with a preview first. */
export function useArranging({ board, movable, mayEdit }: ArrangeSurroundings): ArrangingPanel {
  const mode = shallowRef<ArrangeMode | null>(null);
  const notes = shallowRef<readonly Note[]>([]);
  let opened: Ready | null = null;
  const selected = computed(() => movable.value.filter(isNote));

  async function open(): Promise<Ready> {
    const tools = await loadTools();
    opened ??= { tools, arranging: new tools.Arranging(board) };
    return opened;
  }

  /** The panel may have been closed while the tools were loading. */
  function show(plan: (ready: Ready) => void): void {
    void open().then((ready) => {
      if (mode.value !== null) plan(ready);
    });
  }

  function finish(): void {
    mode.value = null;
    board()?.engine.focus();
  }

  return {
    mode,
    notes,
    canArrange: computed(() => mayEdit() && selected.value.length > 1),
    open: (chosen) => {
      notes.value = selected.value;
      mode.value = chosen;
    },
    showColumns: (columns) => {
      show((ready) => {
        ready.tools.previewColumns(ready.arranging, board(), columns);
      });
    },
    showDeal: (dealt) => {
      show((ready) => {
        ready.tools.previewDeal(ready.arranging, board(), dealt);
      });
    },
    confirm: async () => {
      const { arranging } = await open();
      await arranging.confirm();
      finish();
    },
    close: () => {
      if (mode.value === null) return;
      opened?.arranging.giveUp();
      finish();
    },
  };
}

export function isNote(object: BoardObject): object is Note {
  return object.kind === 'note';
}
