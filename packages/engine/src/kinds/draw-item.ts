import type {
  AnyInk,
  AnyMarker,
  AnyPaper,
  Id,
  InkColor,
  MarkerColor,
  PathCommand,
  PersonColor,
  Rect,
  ShapeProps,
} from '@zukumi/model';
import type { Matrix } from '../geometry.ts';
import type { TextLayout } from '../text/index.ts';
import type { Portrait } from './kind-view.ts';

/**
 * Name of a design token. Each output resolves it for its colour scheme. A colour somebody has mixed
 * stands in place of the last word.
 */
export type ColorName =
  | 'ink'
  | 'ink-soft'
  | 'canvas'
  | 'frame-line'
  | 'sunken'
  | 'hover'
  | 'raised'
  | 'line'
  | 'selection'
  | 'focus'
  | 'note-ink'
  | 'note-meta'
  | `note-${AnyPaper}`
  /** The same papers from behind. */
  | `note-back-${AnyPaper}`
  /** For writing on paper, dark enough for every one of its colours. */
  | `note-text-${Exclude<InkColor, 'ink'>}`
  /** For writing on dark paper, which only people mix. */
  | `note-bright-${AnyInk | 'meta'}`
  | `line-${Exclude<AnyInk, 'ink'>}`
  | `marker-${AnyMarker}`
  /** The same markers on paper. */
  | `marker-paper-${MarkerColor}`
  | `person-${PersonColor}`
  /** Around these colours. Only visible on a dark board, where some of them are too dark. */
  | 'person-edge';

export type { Matrix, PathCommand };

export interface Outline {
  readonly color: ColorName;
  readonly width: number;
  readonly style: Exclude<ShapeProps['strokeStyle'], 'double' | 'zigzag'>;
}

export interface LaidOutText {
  readonly paragraphs: readonly string[];
  readonly layout: TextLayout;
  readonly boxWidth: number;
  /** A writing field shows the letters. The lines at them and the markers of lists stay here. */
  readonly isWritten?: boolean;
}

/** A line whose width changes along the way. */
export interface RibbonItem {
  readonly type: 'ribbon';
  /** Three numbers for each point: x, y and half of the width there. */
  readonly points: Float32Array;
  readonly color: ColorName;
  /** Lets through what lies below it, and never lies on itself twice. */
  readonly isMarker: boolean;
}

export type DrawItem =
  | {
      readonly type: 'path';
      readonly path: readonly PathCommand[];
      readonly fill: ColorName | null;
      readonly stroke: Outline | null;
      /** On top of that of the whole object. */
      readonly opacity?: number;
    }
  /** A sheet with shadow and adhesive edge. The scale sizes both. */
  | {
      readonly type: 'paper';
      readonly width: number;
      readonly height: number;
      readonly scale: number;
      readonly color: ColorName;
    }
  | RibbonItem
  | {
      readonly type: 'image';
      readonly media: Id;
      /** The visible part, as shares of the whole picture. */
      readonly crop: Rect;
      readonly width: number;
      readonly height: number;
    }
  /** A person. Exports leave it out, as files leave the house. */
  | {
      readonly type: 'portrait';
      readonly portrait: Portrait;
      readonly x: number;
      readonly y: number;
      readonly size: number;
    }
  /** In the middle of a square. */
  | { readonly type: 'emoji'; readonly emoji: string; readonly size: number }
  | {
      readonly type: 'text';
      readonly text: LaidOutText;
      readonly color: ColorName;
      readonly x: number;
      readonly y: number;
      readonly scale: number;
      /** Radians, clockwise around its upper left corner. Level if not given. */
      readonly turn?: number;
      /** Not worth a bar where it is too small to read. */
      readonly isExtra?: boolean;
    };

/** Everything visible of one object. The items use its own coordinates. */
export interface DrawGroup {
  readonly object: Id;
  readonly matrix: Matrix;
  /** Around everything that is drawn, on the board. */
  readonly bounds: Rect;
  readonly opacity: number;
  readonly items: readonly DrawItem[];
}
