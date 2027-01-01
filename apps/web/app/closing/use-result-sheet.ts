import type { PeopleOnBoard } from '@zukumi/model/service';
import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue';
import { resultSheetOf, type ResultSheet, type SheetSource } from './result-sheet';

interface PresentSheet {
  readonly source: () => SheetSource;
  readonly mayName: () => boolean;
  readonly loadPeople: () => Promise<PeopleOnBoard>;
  /** Only the names are missing then. */
  readonly onMissing: (error: unknown) => void;
}

const nobody: PeopleOnBoard = { people: [], assignable: [] };

/** The sheet as the board is now, so that nothing stays on it that has been hidden since. */
export function useResultSheet({ source, mayName, loadPeople, onMissing }: PresentSheet): {
  readonly sheet: ComputedRef<ResultSheet>;
  /** Null until they are known. */
  readonly onBoard: Readonly<ShallowRef<PeopleOnBoard | null>>;
} {
  const sheet = computed(() => resultSheetOf(source()));
  const onBoard = shallowRef<PeopleOnBoard | null>(null);
  const needsNames = computed(
    () => mayName() && sheet.value.steps.some(({ assignees }) => assignees.length > 0),
  );

  async function load(isWanted: () => boolean): Promise<void> {
    try {
      const loaded = await loadPeople();
      if (isWanted()) onBoard.value = loaded;
    } catch (error) {
      if (!isWanted()) return;
      onBoard.value = nobody;
      onMissing(error);
    }
  }

  watch(
    needsNames,
    (needs, _before, onCleanup) => {
      let isWanted = true;
      onCleanup(() => {
        isWanted = false;
      });
      onBoard.value = needs ? null : nobody;
      if (needs) void load(() => isWanted);
    },
    { immediate: true },
  );

  return { sheet, onBoard };
}
