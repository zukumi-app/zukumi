import type { Preferences } from '@zukumi/model/service';

export type ToolbarSide = Preferences['toolbarSide'];

export interface LayoutInput {
  /** Of the canvas, in CSS pixels. */
  readonly width: number;
  readonly side: ToolbarSide;
  readonly handedness: Preferences['handedness'];
}

export type Area = 'toolbar' | 'strip' | 'hints' | 'invitation' | 'zoom' | 'panel';
type Row = readonly (Area | null)[];
type Outer = Readonly<Record<'left' | 'right', Area | null>>;

export interface LayoutPlan {
  /** Where the toolbar really is. The choice of the person waits for a wider window. */
  readonly side: ToolbarSide;
  readonly zoom: 'left' | 'right';
  /** The view stands as a column below the upper edge, because the toolbar needs the lower one. */
  readonly isZoomUp: boolean;
  readonly panel: 'left' | 'right' | 'sheet';
  readonly rows: readonly Row[];
  /** The last row has columns of its own, so that a panel above it does not move the toolbar. */
  readonly isBaseApart: boolean;
}

/** Both sides get the same width as long as what stands there fits. */
const evenColumns = 'minmax(min-content, 1fr) minmax(0, auto) minmax(min-content, 1fr)';

const narrow = 820;
/** From here on toolbar and view fit next to each other. */
const wide = 1024;

/** Gives every floating part a place of its own. A place is one rectangle of the grid. */
export function slotsFor({ width, side, handedness }: LayoutInput): LayoutPlan {
  if (width < narrow) return sheetPlan(handedness);
  const zoom = zoomSide(side, handedness);
  const isZoomUp = side === 'bottom' && width < wide;
  const sides = { side, zoom, panel: handedness };
  return {
    ...sides,
    isZoomUp,
    rows: isZoomUp ? rowsBesideView(handedness) : withToolbar(mainRows(sides), side),
    isBaseApart: side === 'bottom' && !isZoomUp,
  };
}

/** Away from an upright toolbar. */
function zoomSide(side: ToolbarSide, handedness: LayoutInput['handedness']): LayoutPlan['zoom'] {
  if (side === 'right') return 'left';
  return side === 'left' ? 'right' : handedness;
}

interface Sides {
  readonly side: ToolbarSide;
  readonly zoom: 'left' | 'right';
  readonly panel: 'left' | 'right';
}

/** View and panel stand next to each other, both from the upper edge on. */
function rowsBesideView(hand: LayoutInput['handedness']): readonly Row[] {
  const row = (center: Area | null): Row =>
    hand === 'left' ? ['zoom', 'panel', center, null] : [null, center, 'panel', 'zoom'];
  return [row('strip'), row('hints'), row(null), ['toolbar', 'toolbar', 'toolbar', 'toolbar']];
}

function mainRows({ side, zoom, panel }: Sides): readonly Row[] {
  /** The outer cells of a row: the view, and the panel unless the view takes its place. */
  const outer = (hasZoom: boolean, hasPanel: boolean): Outer => {
    const areaAt = (place: 'left' | 'right'): Area | null => {
      if (hasZoom && zoom === place) return 'zoom';
      return hasPanel && panel === place ? 'panel' : null;
    };
    return { left: areaAt('left'), right: areaAt('right') };
  };
  const row = (center: Area | null, { left, right }: Outer): Row => [left, center, right];
  return [
    row('strip', outer(false, true)),
    row('hints', outer(false, true)),
    row(null, outer(false, true)),
    // A panel ends above the toolbar and above the view.
    side === 'bottom' ? row('toolbar', outer(true, false)) : row('invitation', outer(true, true)),
  ];
}

function withToolbar(main: readonly Row[], side: ToolbarSide): readonly Row[] {
  switch (side) {
    case 'top':
      return [['toolbar', 'toolbar', 'toolbar'], ...main];
    case 'left':
      return main.map((row) => ['toolbar', ...row]);
    case 'right':
      return main.map((row) => [...row, 'toolbar']);
    case 'bottom':
      return main;
  }
}

function sheetPlan(handedness: Preferences['handedness']): LayoutPlan {
  return {
    side: 'bottom',
    zoom: handedness,
    isZoomUp: true,
    panel: 'sheet',
    rows: [
      ['strip', 'strip', 'strip'],
      handedness === 'left' ? ['zoom', 'hints', null] : [null, 'hints', 'zoom'],
      [null, null, null],
      ['panel', 'panel', 'panel'],
      ['toolbar', 'toolbar', 'toolbar'],
    ],
    isBaseApart: false,
  };
}

/**
 * The plan as values for a CSS grid. Free space goes to the row that holds nothing but the board. A
 * panel beside the board stands there as well, so a low window can ask for some height.
 */
export function gridOf(plan: LayoutPlan): Readonly<Record<string, string>> {
  const { side, panel, rows, isBaseApart } = plan;
  const shown = isBaseApart ? [...rows.slice(0, -1), ['base', 'base', 'base']] : rows;
  const free = panel !== 'sheet' && side === 'top' ? 3 : 2;
  const least = panel === 'sheet' ? '0' : 'var(--least-panel-height, 0)';
  return {
    gridTemplateAreas: areasOf(shown),
    gridTemplateColumns: columnsOf(plan),
    gridTemplateRows: rows
      .map((...[, index]) => (index === free ? `minmax(${least}, 1fr)` : 'auto'))
      .join(' '),
  };
}

function columnsOf({ side, panel, zoom, isZoomUp }: LayoutPlan): string {
  if (panel === 'sheet') return 'auto minmax(0, 1fr) auto';
  // An upright toolbar has a column of its own at the edge, and so has the view at the top.
  const edge = isZoomUp ? zoom : side;
  if (edge === 'left') return `auto ${evenColumns}`;
  return edge === 'right' ? `${evenColumns} auto` : evenColumns;
}

/** The last row on its own. Everything else about its parts follows from the plan. */
export function baseOf({ rows, isBaseApart }: LayoutPlan): Readonly<Record<string, string>> {
  if (!isBaseApart) return {};
  return { gridTemplateAreas: areasOf(rows.slice(-1)), gridTemplateColumns: evenColumns };
}

function areasOf(rows: readonly (readonly (string | null)[])[]): string {
  return rows.map((row) => `"${row.map((area) => area ?? '.').join(' ')}"`).join(' ');
}

/** Pixels from an edge in which the toolbar can be dropped there. */
const reach = 96;

/** The side a dragged toolbar would take. `null` leaves it where it is. */
export function sideAt(
  point: { readonly x: number; readonly y: number },
  canvas: { readonly width: number; readonly height: number },
): ToolbarSide | null {
  const distances = [
    ['bottom', canvas.height - point.y],
    ['left', point.x],
    ['right', canvas.width - point.x],
    ['top', point.y],
  ] as const;
  const [side, distance] = distances.toSorted((a, b) => a[1] - b[1])[0] ?? ['bottom', Infinity];
  return distance <= reach ? side : null;
}
