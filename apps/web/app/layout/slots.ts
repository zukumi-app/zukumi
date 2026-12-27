import type { Preferences } from '@zukumi/model';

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

const across: Outer = { left: 'toolbar', right: 'toolbar' };
/** Both sides get the same width as long as what stands there fits. */
const evenColumns = 'minmax(min-content, 1fr) minmax(0, auto) minmax(min-content, 1fr)';

const narrow = 820;
/** From here on toolbar and view fit next to each other. */
const wide = 1024;

/** Gives every floating part a place of its own. A place is one rectangle of the grid. */
export function slotsFor({ width, side: wanted, handedness }: LayoutInput): LayoutPlan {
  if (width < narrow) return sheetPlan(handedness);
  const side = wanted;
  const zoom = side === 'right' ? 'left' : side === 'left' ? 'right' : handedness;
  const panel = handedness;
  const isZoomUp = side === 'bottom' && width < wide;

  const isShared = panel === zoom;
  const middle = (left: Area | null, center: Area | null, right: Area | null): Row => [
    left,
    center,
    right,
  ];
  /** The outer cells of a row: the view, and the panel unless the view takes its place. */
  const outer = (hasZoom: boolean, hasPanel: boolean): Outer => ({
    left: hasZoom && zoom === 'left' ? 'zoom' : hasPanel && panel === 'left' ? 'panel' : null,
    right: hasZoom && zoom === 'right' ? 'zoom' : hasPanel && panel === 'right' ? 'panel' : null,
  });
  // A panel on the side of the view begins below it or ends above it.
  const cells: readonly (Outer & { readonly center: Area | null })[] = [
    { center: 'strip', ...outer(false, !(isZoomUp && isShared)) },
    { center: 'hints', ...outer(isZoomUp, !(isZoomUp && isShared)) },
    { center: null, ...outer(false, true) },
    // With the toolbar below, a panel ends above it.
    side === 'bottom'
      ? { center: 'toolbar', ...(isZoomUp ? across : outer(true, false)) }
      : { center: 'invitation', ...outer(true, true) },
  ];
  const main = cells.map(({ left, center, right }) => middle(left, center, right));

  const rows: readonly Row[] =
    side === 'top'
      ? [middle('toolbar', 'toolbar', 'toolbar'), ...main]
      : side === 'left'
        ? main.map((row) => ['toolbar', ...row])
        : side === 'right'
          ? main.map((row) => [...row, 'toolbar'])
          : main;
  return { side, zoom, isZoomUp, panel, rows, isBaseApart: side === 'bottom' && !isZoomUp };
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

/** The plan as values for a CSS grid. Free space goes to the row that holds nothing but the board. */
export function gridOf({
  side,
  panel,
  rows,
  isBaseApart,
}: LayoutPlan): Readonly<Record<string, string>> {
  const main = panel === 'sheet' ? 'auto minmax(0, 1fr) auto' : evenColumns;
  const shown = isBaseApart ? [...rows.slice(0, -1), ['base', 'base', 'base']] : rows;
  const free = panel === 'sheet' ? 2 : side === 'top' ? 3 : 2;
  return {
    gridTemplateAreas: areasOf(shown),
    gridTemplateColumns:
      side === 'left' ? `auto ${main}` : side === 'right' ? `${main} auto` : main,
    gridTemplateRows: rows
      .map((_, index) => (index === free ? 'minmax(0, 1fr)' : 'auto'))
      .join(' '),
  };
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
