import {
  applyStyle,
  inkColors,
  isFreeColor,
  kinds,
  pairsOf,
  paperColors,
  penWidths,
  shapeStrokeWidths,
  sizeWithShare,
  styleOf,
  withProps,
  type BoardObject,
  type FreeColor,
  type InkColor,
  type ObjectKind,
  type Operation,
  type PaperColor,
  type Style,
} from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import type { ToolChoice } from '../toolbar/remember-choice';
import { nextListedSize } from './text-sizes';
import { colorIn, common, marksIn, shareIn } from './text-style';

/** Parts of the look that all objects have. A part they differ in has no value. */
export type SharedStyle = { readonly [Part in keyof Style]: Style[Part] | undefined };

/** Single words can have a colour and a size of their own, so the properties alone do not tell. */
function shownStyleOf(object: BoardObject): SharedStyle {
  const style = styleOf(object);
  const { ink, fontSize } = style;
  const pieces = object.kind === 'table' ? [] : marksIn(object);
  if (pieces.length === 0) return style;
  const sizes = pieces.map((marks) => sizeWithShare(fontSize ?? 0, shareIn(marks) ?? 1));
  return {
    ...style,
    ...(ink !== undefined && { ink: common(pieces.map((marks) => colorIn(marks) ?? ink)) }),
    ...(fontSize !== undefined && { fontSize: common(sizes) }),
  };
}

/**
 * Lines between the objects of a diagram are selected along with them, so they take nothing away
 * from what the others share.
 */
export function sharedStyle(objects: readonly BoardObject[]): SharedStyle {
  const lines = objects.filter(({ kind }) => kind === 'connector');
  const others = objects.filter(({ kind }) => kind !== 'connector');
  const deciding = (others.length === 0 ? lines : others).map(shownStyleOf);
  const [first] = deciding;
  if (first === undefined) return {};
  const styles = objects.map(shownStyleOf);
  const parts = pairsOf(first).filter(([part]) =>
    deciding.every((style) => Object.hasOwn(style, part)),
  );
  return Object.fromEntries(
    parts.map(([part, value]) => {
      const isShared = styles.every(
        (style) => !Object.hasOwn(style, part) || style[part] === value,
      );
      return [part, isShared ? value : undefined];
    }),
  );
}

/** Whether one of the objects has another value there than a new one of its kind. */
export function isStyled(objects: readonly BoardObject[], ...parts: (keyof Style)[]): boolean {
  return objects.some((object) => {
    const style = styleOf(object);
    const usual = styleOf(withProps(object, usualProps(object)));
    return parts.some((part) => style[part] !== usual[part]);
  });
}

/** A marker begins with other values than a pen. */
function usualProps(object: BoardObject): Record<string, unknown> {
  if (object.kind !== 'stroke') return { ...kinds[object.kind].defaults() };
  return { ...completePreferences().toolDefaults.stroke[object.props.tool] };
}

/** Changes the look of all objects that know it. Those that already look like this are left out. */
export function styleOperations(objects: readonly BoardObject[], style: Style): Operation[] {
  return objects.flatMap((object): Operation[] => {
    const before: Readonly<Record<string, unknown>> = { ...object.props };
    const changed = Object.entries(applyStyle(object, style)).filter(
      ([name, value]) => before[name] !== value,
    );
    return changed.length === 0
      ? []
      : [{ op: 'set', object: object.id, props: Object.fromEntries(changed) }];
  });
}

/** What the tool of the kind takes over for its next object. */
export function choiceFrom(object: BoardObject, style: Style): ToolChoice | null {
  // Tools keep a look under the names of the properties.
  const look = applyStyle(object, style);
  if (object.kind === 'shape') return { tool: 'shape', look };
  // New frames only take over the fill, so that they stay calm.
  if (object.kind !== 'frame' || style.fill === undefined) return null;
  return { tool: 'frame', look: { fill: object.props.fill, ...look } };
}

/** Each object goes to the next text size of its own. */
export function steppedSizes(objects: readonly BoardObject[], by: 1 | -1): Operation[] {
  return objects.flatMap((object) => {
    const { fontSize } = styleOf(object);
    const next = fontSize === undefined ? null : nextListedSize(fontSize, by, 96);
    return next === null ? [] : styleOperations([object], { fontSize: next });
  });
}

/**
 * A line or a sheet has just one colour, and that is what it is called. Only what has a filling and a
 * border needs both names.
 */
export function hasFillAndBorder(objects: readonly BoardObject[]): boolean {
  return objects.some((object) => {
    const { fill, stroke } = styleOf(object);
    return fill !== undefined && stroke !== undefined;
  });
}

/** A drawn line keeps the widths it was drawn with. */
export function strokeWidthsFor(objects: readonly BoardObject[]): readonly number[] {
  return objects.every(({ kind }) => kind === 'stroke') ? penWidths : shapeStrokeWidths;
}

const paper: ReadonlySet<ObjectKind> = new Set(['note', 'card', 'stack', 'pad']);
const lines: ReadonlySet<ObjectKind> = new Set(['connector', 'mindmap_node', 'stroke']);

/** Only what suits all of them: paper always has a colour, and so has a line. */
export function fillsFor(objects: readonly BoardObject[]): readonly (PaperColor | 'none')[] {
  return objects.some(({ kind }) => paper.has(kind)) ? paperColors : ['none', ...paperColors];
}

type StrokeColor = InkColor | 'none' | 'usual';

export function strokesFor(objects: readonly BoardObject[]): readonly StrokeColor[] {
  const frames = objects.filter(({ kind }) => kind === 'frame').length;
  if (frames > 0) return frames === objects.length ? ['usual', ...inkColors] : inkColors;
  return objects.some(({ kind }) => lines.has(kind)) ? inkColors : ['none', ...inkColors];
}

/** The colours of new objects of these kinds, as far as they agree. */
export function usualColors(objects: readonly BoardObject[]): {
  readonly fill: PaperColor | 'none' | undefined;
  readonly stroke: StrokeColor | undefined;
} {
  const fresh = objects.map((object) => withProps(object, { ...kinds[object.kind].defaults() }));
  const { fill, stroke } = sharedStyle(fresh);
  return { fill: named(fill), stroke: named(stroke) };
}

function named<Named extends string>(color: Named | FreeColor | undefined): Named | undefined {
  return color === undefined || isMixed(color) ? undefined : color;
}

const isMixed = (color: string): color is FreeColor => isFreeColor(color);
