import { laneTitleRoom, type Id, type PaperColor } from '@zukumi/model';
import type { Layout, Place, Way } from '../layout.ts';
import type { AreaColor } from './areas.ts';
import { gap, note, type Block } from './block.ts';

const cell = { width: 360, height: 240 };
/** Lanes lie close together, and what stands on an arrow between them needs room. */
const laneHeight = 300;
/** Lines without tips branch out from below, like a tree. */
const branching = { from: 'bottom', to: 'top' } as const;
const looks = {
  step: { variant: 'rounded_rectangle', fill: 'white', width: 240, height: 160 },
  end: { variant: 'ellipse', fill: 'mint', width: 240, height: 160 },
  question: { variant: 'diamond', fill: 'sky', width: 280, height: 200 },
  main: { variant: 'rounded_rectangle', fill: 'lilac', width: 260, height: 160 },
} as const;

type BoxPlan = readonly [text: string, column: number, row: number, look?: keyof typeof looks];

type Link = readonly [from: number, to: number, caption?: string | null, way?: Way];

interface Diagram {
  /** Columns and rows may be halves, to stand between others. */
  readonly boxes: readonly BoxPlan[];
  /**
   * By the place of the boxes in their list. A caption stands on the line. Without a way, each arrow takes
   * the nearest sides.
   */
  readonly links: readonly Link[];
  readonly lines?: 'arrows' | 'plain';
  /** Whoever does what stands in this row. */
  readonly lanes?: readonly string[];
}

/** Boxes on a grid with connectors between them. */
export function diagram({ boxes, links, lines = 'arrows', lanes }: Diagram): Block {
  const columns = Math.max(...boxes.map(([, column]) => column)) + 1;
  const rows = lanes?.length ?? Math.max(...boxes.map(([, , row]) => row)) + 1;
  const room = lanes === undefined ? 0 : laneTitleRoom.regular.rows + gap;

  function drawBoxes(layout: Layout, place: Place, parent: Id): Id[] {
    const size = { width: (place.width - room) / columns, height: place.height / rows };
    return boxes.map(([text, column, row, look = 'step']) => {
      const { width, height, ...drawn } = looks[look];
      const x = place.x + room + (column + 0.5) * size.width - width / 2;
      const y = place.y + (row + 0.5) * size.height - height / 2;
      return layout.shape(text, { x, y, width, height }, drawn, parent);
    });
  }

  return {
    size: {
      width: room + columns * cell.width,
      height: rows * (lanes === undefined ? cell.height : laneHeight),
    },
    draw({ layout, place, frame }) {
      const holder =
        lanes === undefined
          ? frame
          : layout.lanes(place, place.height / lanes.length, lanes, frame);
      const ids = drawBoxes(layout, place, holder);
      const isPlain = lines === 'plain';
      for (const [from, to, caption = null, way = isPlain ? branching : {}] of links) {
        const ends = [ids[from] ?? '', ids[to] ?? ''] as const;
        layout.connector(...ends, frame, { isPlain, caption, way });
      }
    },
  };
}

/** Boxes in a row that lead from one to the next. */
export function chain(fill: AreaColor, ...steps: readonly string[]): Block {
  const between = 3 * gap;
  const height = 120;
  return {
    size: { width: steps.length * (240 + between) - between, height },
    draw({ layout, place, frame }) {
      const step = (place.width + between) / steps.length;
      const look = { variant: 'rounded_rectangle', fill } as const;
      const size = { width: step - between, height };
      const ids = steps.map((text, index) =>
        layout.shape(text, { x: place.x + index * step, y: place.y, ...size }, look, frame),
      );
      ids.slice(1).forEach((id, index) => {
        layout.connector(ids[index] ?? id, id, frame);
      });
    },
  };
}

interface Notes {
  readonly color: PaperColor | readonly PaperColor[];
  readonly perRow: number;
  readonly isWide?: boolean;
  readonly scale?: number;
}

/** Notes that already lie there, as questions or to be filled in. */
export function notes(
  { color, perRow, isWide = false, scale = 1 }: Notes,
  ...texts: readonly string[]
): Block {
  const colors = typeof color === 'string' ? [color] : color;
  const [across, down] = [(isWide ? 340 : note) * scale + gap, note * scale + gap];
  return {
    size: { width: perRow * across - gap, height: Math.ceil(texts.length / perRow) * down - gap },
    draw({ layout, place, frame }) {
      texts.forEach((text, index) => {
        const x = place.x + (index % perRow) * across;
        const y = place.y + Math.floor(index / perRow) * down;
        const look = { color: colors[index % colors.length] ?? 'straw', scale } as const;
        layout.note(text, { x, y }, { ...look, format: isWide ? 'wide' : 'normal' }, frame);
      });
    },
  };
}

type Branch = readonly [text: string, ...topics: string[]];

/** A topic with branches on both sides. */
export function mindmap(root: string, left: readonly Branch[], right: readonly Branch[]): Block {
  return {
    size: { width: 1_360, height: 640 },
    draw({ layout, place, frame }) {
      layout.mindmap(root, { left, right }, place, frame);
    },
  };
}
