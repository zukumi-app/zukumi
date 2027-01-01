import { tokens } from '@zukumi/design';
import { type FrameEdge, type FrameProps, frameSides, type Point } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import {
  doubleDistance,
  type DrawnLine,
  type LineStyle,
  linesAlong,
  type StyledLine,
} from './line-styles.ts';
import type { ColorName, DrawItem, PathCommand } from './draw-item.ts';
import {
  type FrameForm,
  depthWithin,
  isRough,
  patternOf,
  radiiOf,
  roughArea,
  roughOutline,
  sidePath,
} from './frame-edges.ts';
import { inkName, inkOn } from './ink-name.ts';
import type { KindView } from './kind-view.ts';
import { sheetPath } from './paths.ts';
import { titleArea, titleItems, titlePlace, withTitleAbove } from './title-above.ts';

type PathItem = Extract<DrawItem, { type: 'path' }>;

const RADIUS = {
  compact: { square: 0, slight: tokens.rounded.frame, round: 20, rounder: 40 },
  regular: { square: 0, slight: tokens.rounded.md, round: 36, rounder: 72 },
} as const;
const LINE_WIDTH = 1;
/** Dashes lie on the paper as a whole. Half beside it, they would be lost against a dark board. */
const DASH_INSET = 3;
/** Whoever has chosen a line wants to see it. */
const CHOSEN_LINE_WIDTH = 2;

/** Without an area and without any line, nobody would find the frame again. So it keeps the usual one. */
function visible(props: FrameProps): FrameProps {
  const { fill, edgeTop, edgeRight, edgeBottom, edgeLeft } = props;
  const edges = [fill, edgeTop, edgeRight, edgeBottom, edgeLeft];
  if (edges.some((each) => each !== 'none')) return props;
  const smooth = 'smooth' as const;
  return {
    ...{ ...props, lineColor: 'usual' },
    ...{ edgeTop: smooth, edgeRight: smooth, edgeBottom: smooth, edgeLeft: smooth },
  };
}

function formOf(props: FrameProps): FrameForm {
  const { width, height, density, corners, cornersAt } = props;
  return {
    ...{ width, height, radius: RADIUS[density][corners], roundAt: cornersAt },
    edges: {
      top: props.edgeTop,
      right: props.edgeRight,
      bottom: props.edgeBottom,
      left: props.edgeLeft,
    },
  };
}

/** The area and the line around it. In one piece as long as the graphics card can draw it so. */
function sheetItems(props: FrameProps): DrawItem[] {
  const form = formOf(props);
  const fill = props.fill === 'none' ? null : (`note-${props.fill}` as const);
  const looks = frameSides.map((side) => form.edges[side]);
  const isRoughAtAll = looks.some(isRough);
  if (
    !isRough(form.edges.top) &&
    form.edges.top !== 'none' &&
    looks.every((look) => look === form.edges.top)
  ) {
    return plainItems(props, form, fill);
  }
  const lines = linesOf(props, form);
  if (fill === null) return lines;
  const path = isRoughAtAll ? roughArea(form) : plainPath(form);
  return [{ type: 'path', path, fill, stroke: null }, ...lines];
}

/** The style in which the line runs along an edge, whatever its way. */
function styleOf(edge: FrameEdge): LineStyle {
  return edge === 'dashed' || edge === 'dash_dotted' || edge === 'double' ? edge : 'solid';
}

/** With one line of the same style around everything. */
function plainItems(props: FrameProps, form: FrameForm, fill: ColorName | null): PathItem[] {
  const look = lookOf(props, styleOf(form.edges.top));
  const lines = linesAlong(plainPath(form, lineInset(props)), look).map(lineItem);
  if (lineInset(props) > 0) {
    return [{ type: 'path', path: plainPath(form), fill, stroke: null }, ...lines];
  }
  return lines.map((line, index) => (index === 0 ? { ...line, fill } : line));
}

/** How far the line lies within the frame. */
function lineInset(props: FrameProps): number {
  const { edges } = formOf(props);
  const style = styleOf(edges.top);
  const isDashed = style !== 'solid' && style !== 'double';
  const isAround = frameSides.every((side) => edges[side] === edges.top);
  if (!isDashed || !isAround || props.fill === 'none') return 0;
  return Math.min(DASH_INSET, props.width / 4, props.height / 4);
}

function plainPath(form: FrameForm, inset = 0): PathCommand[] {
  const { width, height } = form;
  return sheetPath(grow({ x: 0, y: 0, width, height }, -inset), radiiOf(form), inset);
}

/** One line around everything, or one for each side if they differ in more than their way. */
function linesOf(props: FrameProps, form: FrameForm): PathItem[] {
  const drawn = frameSides.filter((side) => form.edges[side] !== 'none');
  const styles = drawn.map((side) => styleOf(form.edges[side]));
  if (drawn.length === 4 && styles.every((style) => style === 'solid')) {
    return linesAlong(roughOutline(form), lookOf(props, 'solid')).map(lineItem);
  }
  const single = drawn.filter((side) => form.edges[side] !== 'double');
  const { color, width } = lookOf(props, 'double');
  const distance = Math.min(doubleDistance(width), props.width / 4, props.height / 4);
  const doubled = areLaterPartsHere() ? later().doubleSides(form, distance) : [];
  return [
    ...single.flatMap((side) =>
      linesAlong(sidePath(form, side), lookOf(props, styleOf(form.edges[side]))),
    ),
    ...doubled.map((path) => ({ path, stroke: { color, width, style: 'solid' as const } })),
  ].map(lineItem);
}

/**
 * Whether the point is at a line, or at the end of the area. A rough side is caught everywhere between
 * its peaks and its valleys.
 */
function isAtEdge(props: FrameProps, point: Point, reach: number): boolean {
  const form = formOf(props);
  const { edges, width, height } = form;
  const depth = depthWithin(form, point);
  if (depth < -reach) return false;
  const { x, y } = point;
  const away = { top: y, right: width - x, bottom: height - y, left: x };
  const least = Math.min(...Object.values(away));
  return frameSides.some((side) => {
    if (props.fill === 'none' && edges[side] === 'none') return false;
    const within = depthOf(props, form, edges[side]);
    // Around a corner the line is further away from its side than the side next to it.
    return depth <= within + reach && away[side] <= Math.max(least, within) + reach;
  });
}

/** How far into the frame a line reaches from its side. */
function depthOf(props: FrameProps, form: FrameForm, edge: FrameEdge): number {
  if (isRough(edge)) return patternOf(form).depth;
  return edge === 'double' ? doubleDistance(lineWidth(props)) : lineInset(props);
}

function lookOf(props: FrameProps, style: LineStyle): StyledLine {
  return { color: lineColorOf(props, style !== 'solid'), width: lineWidth(props), style };
}

function lineItem(line: DrawnLine): PathItem {
  return { type: 'path', fill: null, ...line };
}

function lineWidth(props: FrameProps): number {
  const isSmooth = Object.values(formOf(props).edges).every((edge) => edge === 'smooth');
  return props.lineColor === 'usual' && isSmooth ? LINE_WIDTH : CHOSEN_LINE_WIDTH;
}

/** What lies on the paper has to stand out against it, and it is light in the dark as well. */
function lineColorOf({ fill, lineColor }: FrameProps, isOnPaper: boolean): ColorName {
  if (isOnPaper && fill !== 'none') {
    return inkOn(fill, lineColor === 'usual' ? 'grey' : lineColor);
  }
  return lineColor === 'usual' ? 'frame-line' : inkName(lineColor);
}

export const frameView: KindView<'frame'> = {
  textBox: ({ props }, ...[, , { titleScale }]) => titlePlace(props, titleScale),

  draw(object, context) {
    return [
      ...sheetItems(visible(object.props)),
      ...titleItems(context.text('text'), titlePlace(object.props, context.titleScale)),
    ];
  },

  /** What lies within stays reachable, so a frame is only caught at its edge and its title. */
  hit({ props: chosen, texts }, point, tolerance, { titleScale }) {
    const props = visible(chosen);
    const reach = tolerance + lineWidth(props) / 2;
    if (isAtEdge(props, point, reach)) return { type: 'edge' };
    return contains(titleArea(texts['text'], props, titleScale), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent: ({ props }, { titleScale }) => withTitleAbove(props, titleScale),
};
