import type { BoardObject, Id, ObjectOf, Rect } from '@zukumi/model';
import { computed, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { Arranging, ArrangingBoard } from './arranging';
import type { Note, TitledColumn } from './column-plan';

export type ArrangeMode = 'sort' | 'deal';

export interface ArrangeSurroundings {
  board(): (ArrangingBoard & BoundsOfObjects) | null;
  readonly movable: Readonly<Ref<readonly BoardObject[]>>;
  mayEdit(): boolean;
}

interface BoundsOfObjects {
  readonly engine: { bounds(id: Id): Rect | null; focus(): void };
}

const loadTools = () => import('./arranging-tools');
type Tools = Awaited<ReturnType<typeof loadTools>>;

/** Puts several notes in order or deals them, always with a preview first. */
export function useArranging({ board, movable, mayEdit }: ArrangeSurroundings): {
  mode: Readonly<ShallowRef<ArrangeMode | null>>;
  /** The notes the open panel is about. Later changes of the selection do not matter to it. */
  notes: Readonly<ShallowRef<readonly Note[]>>;
  canArrange: ComputedRef<boolean>;
  open: (mode: ArrangeMode) => void;
  showColumns: (columns: readonly TitledColumn[]) => void;
  showDeal: (dealt: ReadonlyMap<ObjectOf<'frame'>, readonly Id[]>) => void;
  confirm: () => Promise<void>;
  close: () => void;
} {
  const mode = shallowRef<ArrangeMode | null>(null);
  const notes = shallowRef<readonly Note[]>([]);
  let opened: { readonly tools: Tools; readonly arranging: Arranging } | null = null;
  const selected = computed(() => movable.value.filter(isNote));

  async function open(): Promise<NonNullable<typeof opened>> {
    const tools = await loadTools();
    opened ??= { tools, arranging: new tools.Arranging(board) };
    return opened;
  }

  /** The panel may have been closed while the tools were loading. */
  function show(plan: (open: NonNullable<typeof opened>) => void): void {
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
      show(({ arranging, tools: { columnPlan, columnsSize } }) => {
        const view = board()?.session?.view;
        if (view === undefined || columns.length === 0) {
          arranging.preview(null);
          return;
        }
        const corner = arranging.freePlace(columnsSize(columns));
        arranging.preview(columnPlan(columns, corner, { view, newId: () => crypto.randomUUID() }));
      });
    },
    showDeal: (dealt) => {
      show(({ arranging, tools: { filledFrames, framePlan } }) => {
        const current = board();
        const view = current?.session?.view;
        if (current === null || view === undefined || dealt.size === 0) {
          arranging.preview(null);
          return;
        }
        const takenIn = (frame: Id, without: ReadonlySet<Id>): Rect[] =>
          [...view.ids()].flatMap((id) => {
            const isInside = view.get(id)?.props.parent === frame && !without.has(id);
            return isInside ? (current.engine.bounds(id) ?? []) : [];
          });
        const noteOf = (id: Id): Note | undefined => {
          const object = view.get(id);
          return object !== undefined && isNote(object) ? object : undefined;
        };
        arranging.preview(framePlan(filledFrames(dealt, noteOf, takenIn)));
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

function isNote(object: BoardObject): object is Note {
  return object.kind === 'note';
}
