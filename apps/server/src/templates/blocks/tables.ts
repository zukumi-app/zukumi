import { kanbanColumn } from '@zukumi/model';
import type { Block } from './block.ts';

interface Table {
  readonly columns: readonly string[];
  /** Named by their first cell. */
  readonly rows?: readonly string[];
  /** At least this many below. If there is more room, more of them fill it. */
  readonly emptyRows?: number;
  /** Of each column. */
  readonly widths: readonly number[];
  readonly rowHeight?: number;
}

const head = 64;

/** The first row names the columns. */
export function table({ columns, rows = [], emptyRows = 0, widths, rowHeight = 88 }: Table): Block {
  const width = widths.reduce((sum, each) => sum + each, 0);
  const others = columns.slice(1).map(() => null);
  return {
    size: { width, height: head + (rows.length + emptyRows) * rowHeight },
    draw({ layout, place, frame }) {
      const room = Math.floor((place.height - head) / rowHeight) - rows.length;
      const empty = Array.from({ length: emptyRows === 0 ? 0 : room }, () => [null, ...others]);
      const cells = [[...columns], ...rows.map((row) => [row, ...others]), ...empty];
      const share = place.width / width;
      const size = {
        widths: widths.map((each) => each * share),
        heights: cells.map((_, index) => (index === 0 ? head : rowHeight)),
      };
      layout.table(place, size, cells, frame);
    },
  };
}

interface KanbanColumn {
  readonly title: string;
  readonly cards?: readonly string[];
}

/** Cards that move from column to column. */
export function kanban(...columns: readonly KanbanColumn[]): Block {
  const { gap } = kanbanColumn.regular;
  const widthOf = (whole: number): number => (whole - gap) / columns.length - gap;
  return {
    size: { width: columns.length * (360 + gap) + gap, height: 760 },
    draw({ layout, place, frame }) {
      const all = columns.map(({ title, cards = [] }) => ({ title, cards }));
      layout.kanban(place, widthOf(place.width), all, frame);
    },
  };
}
