import { laneTitleRoom } from '@zukumi/model';
import type { AreaColor } from './areas.ts';
import { textSize } from '../layout.ts';
import { gap, note, type Block } from './block.ts';

interface Schedule {
  readonly columns: readonly string[];
  readonly lanes: readonly string[];
  /** Columns are counted from 0. A bar ends where the column `to` begins. */
  readonly bars?: readonly {
    readonly text: string;
    readonly lane: number;
    readonly from: number;
    readonly to: number;
    readonly fill: AreaColor;
  }[];
  /** Wide ones, each in the middle of its column. */
  readonly notes?: readonly {
    readonly text: string;
    readonly lane: number;
    readonly column: number;
    readonly color: AreaColor;
  }[];
  /** At the beginning of a column. */
  readonly milestones?: readonly { readonly lane: number; readonly at: number }[];
  readonly columnWidth: number;
}

const head = 56;
const wideNote = 340;
const laneHeight = { bars: 176, notes: note + 2 * gap };
const barHeight = 104;
const milestone = 56;

/** Lanes with bars or notes below the heads of the columns. */
export function schedule({
  columns,
  lanes,
  bars = [],
  notes = [],
  milestones = [],
  columnWidth,
}: Schedule): Block {
  const leastHeight = notes.length === 0 ? laneHeight.bars : laneHeight.notes;
  return {
    size: {
      width: laneTitleRoom.regular.rows + columns.length * columnWidth,
      height: head + gap / 2 + lanes.length * leastHeight,
    },
    draw({ layout, place, frame }) {
      const [left, top] = [place.x + laneTitleRoom.regular.rows, place.y + head + gap / 2];
      const width = (place.x + place.width - left) / columns.length;
      const size = (place.y + place.height - top) / lanes.length;
      columns.forEach((text, index) => {
        const x = left + index * width;
        const spot = { x: x + gap / 6, y: place.y, width: width - gap / 3, height: head };
        layout.area(text, spot, 'mist', frame);
      });
      const holder = layout.lanes({ ...place, y: top }, size, lanes, frame);
      const middleOf = (lane: number): number => top + (lane + 0.5) * size;
      for (const { text, lane, from, to, fill } of bars) {
        const x = left + from * width + gap / 2;
        const y = middleOf(lane) - barHeight / 2;
        const spot = { x, y, width: (to - from) * width - gap, height: barHeight };
        layout.shape(text, spot, { variant: 'rounded_rectangle', fill, stroke: 'none' }, holder);
      }
      for (const { text, lane, column, color } of notes) {
        const x = left + (column + 0.5) * width - wideNote / 2;
        const spot = { x, y: middleOf(lane) - note / 2 };
        // Alone on a note, a short text would be larger than all headings.
        const look = { color, format: 'wide', scale: 1, fontSizeLimit: textSize } as const;
        layout.note(text, spot, look, holder);
      }
      for (const { lane, at } of milestones) {
        const spot = { x: left + at * width - milestone / 2, y: middleOf(lane) - milestone / 2 };
        const look = { variant: 'diamond', fill: 'salmon' } as const;
        layout.shape(null, { ...spot, width: milestone, height: milestone }, look, holder);
      }
    },
  };
}
