import type { Paper } from '@zukumi/engine/export';
import { formats, papers, type Format, type Look } from './choices';

interface Item<Value> {
  readonly value: Value;
  readonly label: string;
}

export interface ExportItems {
  readonly formatItems: ComputedRef<Item<Format>[]>;
  readonly schemeItems: ComputedRef<Item<Look['scheme']>[]>;
  readonly paperItems: Item<Paper>[];
  readonly spreadItems: ComputedRef<Item<'several' | 'one'>[]>;
}

/** The choices of the dialog in words. */
export function useExportItems(isEachFrame: Readonly<Ref<boolean>>): ExportItems {
  const text = useText();
  return {
    formatItems: computed(() =>
      formats.map((value) => ({ value, label: text(`exporting.formats.${value}`) })),
    ),
    schemeItems: computed(() =>
      (['light', 'dark'] as const).map((value) => ({
        value,
        label: text(`exporting.schemes.${value}`),
      })),
    ),
    paperItems: papers.map((value) => ({ value, label: text(`exporting.print.papers.${value}`) })),
    spreadItems: computed(() => [
      {
        value: 'one',
        label: text(isEachFrame.value ? 'exporting.print.oneEach' : 'exporting.print.one'),
      },
      { value: 'several', label: text('exporting.print.several') },
    ]),
  };
}
