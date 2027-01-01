import type { AnyInk, AnyMarker, AnyPaper } from './colors.ts';
import type { FrameCorners, FrameEdge, FrameSide } from './kinds/frame.ts';
import type { ObjectKind } from './kinds/index.ts';
import type { ShapeProps } from './kinds/shape.ts';
import { widthWithLetters } from './kinds/text.ts';
import { isAllowedChange } from './known-names.ts';
import { propsOf, type BoardObject } from './objects.ts';

/** Look of an object that others can take over. Neither text nor measures belong to it. */
export interface Style {
  fill?: AnyPaper | 'none';
  /** Border of an area, or the line itself. */
  stroke?: AnyInk | 'none' | 'usual';
  strokeWidth?: number;
  strokeStyle?: ShapeProps['strokeStyle'];
  /** Colour and width of a marker. With those of other lines it would hide the text below it. */
  marker?: AnyMarker;
  markerWidth?: number;
  opacity?: number;
  /** Colour of the text. */
  ink?: AnyInk;
  fontSize?: number;
  align?: ShapeProps['align'];
  verticalAlign?: ShapeProps['verticalAlign'];
  corners?: FrameCorners;
  cornersAt?: FrameSide | 'all';
  edgeTop?: FrameEdge;
  edgeRight?: FrameEdge;
  edgeBottom?: FrameEdge;
  edgeLeft?: FrameEdge;
}

type PropertyOfPart = { readonly [Part in keyof Style]: string };

/** Property that carries each part of the style. */
const propertiesOfStyle: Readonly<Record<ObjectKind, PropertyOfPart>> = {
  note: { fill: 'color' },
  text: { ink: 'color', fontSize: 'fontSize' },
  shape: {
    fill: 'fill',
    stroke: 'stroke',
    strokeWidth: 'strokeWidth',
    strokeStyle: 'strokeStyle',
    opacity: 'opacity',
    ink: 'textColor',
    fontSize: 'fontSize',
    align: 'align',
    verticalAlign: 'verticalAlign',
  },
  connector: { stroke: 'color', strokeWidth: 'strokeWidth', strokeStyle: 'strokeStyle' },
  frame: {
    fill: 'fill',
    stroke: 'lineColor',
    corners: 'corners',
    cornersAt: 'cornersAt',
    edgeTop: 'edgeTop',
    edgeRight: 'edgeRight',
    edgeBottom: 'edgeBottom',
    edgeLeft: 'edgeLeft',
  },
  hidden_sheet: {},
  stroke: { stroke: 'color', strokeWidth: 'width' },
  image: {},
  table: { fontSize: 'fontSize', align: 'align', verticalAlign: 'verticalAlign' },
  card: { fill: 'color' },
  kanban: {},
  mindmap_node: { stroke: 'color' },
  sticker: {},
  link_card: {},
  lanes: {},
  stack: { fill: 'color' },
  person_figure: {},
  pad: { fill: 'color' },
};

const propertiesOfMarker: PropertyOfPart = { marker: 'color', markerWidth: 'width' };

function propertiesFor(object: BoardObject): PropertyOfPart {
  const isMarker = object.kind === 'stroke' && object.props.tool === 'marker';
  return isMarker ? propertiesOfMarker : propertiesOfStyle[object.kind];
}

export function styleOf(object: BoardObject): Style {
  const props = propsOf(object);
  return Object.fromEntries(
    Object.entries(propertiesFor(object)).map(([part, name]) => [part, props[name]]),
  );
}

/** Properties to set, only those the object has and in values it allows. */
export function applyStyle(object: BoardObject, style: Style): Record<string, unknown> {
  const names: Readonly<Record<string, string>> = propertiesFor(object);
  const props = Object.fromEntries(
    Object.entries<unknown>({ ...style }).flatMap(([part, value]): [string, unknown][] => {
      const name = names[part];
      if (name === undefined || !isAllowedChange(object, { [name]: value })) return [];
      return [[name, value]];
    }),
  );
  if (object.kind !== 'text' || typeof props['fontSize'] !== 'number') return props;
  const width = widthWithLetters(object.props, props['fontSize']);
  return width === object.props.width ? props : { ...props, width };
}
