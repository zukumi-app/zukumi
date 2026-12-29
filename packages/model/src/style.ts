import type { InkColor, PaperColor } from './colors.ts';
import type { ObjectKind } from './kinds/index.ts';
import type { ShapeProps } from './kinds/shape.ts';
import { widthWithLetters } from './kinds/text.ts';
import { isAllowedChange } from './known-names.ts';
import { propsOf, type BoardObject } from './objects.ts';

/** Look of an object that others can take over. Neither text nor measures belong to it. */
export interface Style {
  fill?: PaperColor | 'none';
  /** Border of an area, or the line itself. */
  stroke?: InkColor | 'none';
  strokeWidth?: number;
  strokeStyle?: ShapeProps['strokeStyle'];
  opacity?: number;
  /** Colour of the text. */
  ink?: InkColor;
  fontSize?: number;
  align?: ShapeProps['align'];
  verticalAlign?: ShapeProps['verticalAlign'];
}

/** Property that carries each part of the style. */
const propertiesOfStyle: Readonly<Record<ObjectKind, { readonly [Part in keyof Style]: string }>> =
  {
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
    frame: { fill: 'fill' },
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

export function styleOf(object: BoardObject): Style {
  const props = propsOf(object);
  return Object.fromEntries(
    Object.entries(propertiesOfStyle[object.kind]).map(([part, name]) => [part, props[name]]),
  );
}

/** Properties to set, only those the object has and in values it allows. */
export function applyStyle(object: BoardObject, style: Style): Record<string, unknown> {
  // A marker keeps its own colours and widths. With others it would hide the text below it.
  if (object.kind === 'stroke' && object.props.tool === 'marker') return {};
  const names: Readonly<Record<string, string>> = propertiesOfStyle[object.kind];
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
