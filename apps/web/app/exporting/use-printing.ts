import type { Drawing, Paper, Sheet } from '@zukumi/engine/export';
import type { ComputedRef, ShallowRef } from 'vue';
import type { BoardExport } from './board-export';
import type { Look } from './choices';
import { printSheets, type PrintedSheet } from './print-sheets';

/** More would keep the browser busy for minutes, and hardly anybody means it. */
export const MOST_SHEETS = 100;

export interface Printing {
  readonly paper: ShallowRef<Paper>;
  readonly isSpread: ShallowRef<boolean>;
  readonly isPreparing: Readonly<ShallowRef<boolean>>;
  readonly hasFailed: Readonly<ShallowRef<boolean>>;
  readonly sheets: ComputedRef<readonly Sheet[]>;
  readonly isPossible: ComputedRef<boolean>;
  /** Answers whether the dialog of the system has opened. */
  readonly print: (look: Look) => Promise<boolean>;
}

/** Spreads drawings over sheets of paper and hands them to the printer. */
export function usePrinting(
  source: Readonly<ShallowRef<Pick<BoardExport, 'sheetsOf' | 'drawSheets'> | null>>,
  drawings: Readonly<ShallowRef<readonly Drawing[] | null>>,
  start: { readonly paper: Paper; readonly isSpread: boolean },
  /** Whether what the source shows may still be taken along. */
  mayTake: () => boolean,
): Printing {
  const paper = shallowRef<Paper>(start.paper);
  const isSpread = shallowRef(start.isSpread);
  const isPreparing = shallowRef(false);
  const hasFailed = shallowRef(false);

  const sheets = computed<readonly Sheet[]>(
    () => source.value?.sheetsOf(drawings.value ?? [], paper.value, isSpread.value) ?? [],
  );
  const isPossible = computed(
    () => sheets.value.length > 0 && sheets.value.length <= MOST_SHEETS && !isPreparing.value,
  );

  /** Answers whether the dialog of the system has opened. */
  async function print(look: Look): Promise<boolean> {
    const { value: opened } = source;
    if (opened === null || !isPossible.value) return false;
    isPreparing.value = true;
    hasFailed.value = false;
    // People have to see that something happens before the work begins.
    await nextTick();
    try {
      const wanted = sheets.value;
      const pictures = await opened.drawSheets(wanted, look);
      const printed = wanted.flatMap((sheet, index): PrintedSheet[] => {
        const content = pictures[index];
        return content === undefined ? [] : [{ sheet, content }];
      });
      await printSheets(printed, () => source.value === opened && mayTake());
      return true;
    } catch (error) {
      reportError(error);
      hasFailed.value = true;
      return false;
    } finally {
      isPreparing.value = false;
    }
  }

  return { paper, isSpread, isPreparing, hasFailed, sheets, isPossible, print };
}
