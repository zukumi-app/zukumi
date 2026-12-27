import {
  applyStyle,
  inkColors,
  paperColors,
  styleOf,
  type BoardObject,
  type InkColor,
  type ObjectKind,
  type Operation,
  type PaperColor,
  type Style,
} from '@zukumi/model';

/** Parts of the look that all objects have. A part they differ in has no value. */
export type SharedStyle = { readonly [Part in keyof Style]: Style[Part] | undefined };

/**
 * Lines between the objects of a diagram are selected along with them, so they take nothing away
 * from what the others share.
 */
export function sharedStyle(objects: readonly BoardObject[]): SharedStyle {
  const lines = objects.filter(({ kind }) => kind === 'connector');
  const others = objects.filter(({ kind }) => kind !== 'connector');
  const deciding = (others.length === 0 ? lines : others).map(styleOf);
  const [first] = deciding;
  if (first === undefined) return {};
  const styles = objects.map(styleOf);
  const parts = Object.entries(first).filter(([part]) =>
    deciding.every((style) => Object.hasOwn(style, part)),
  );
  return Object.fromEntries(
    parts.map(([part, value]) => {
      const isShared = styles.every(
        (style) => !Object.hasOwn(style, part) || style[part as keyof Style] === value,
      );
      return [part, isShared ? value : undefined];
    }),
  );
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

const paper: ReadonlySet<ObjectKind> = new Set(['note', 'card', 'stack', 'pad']);
const lines: ReadonlySet<ObjectKind> = new Set(['connector', 'mindmap_node', 'stroke']);

/** Only what suits all of them: paper always has a colour, and so has a line. */
export function fillsFor(objects: readonly BoardObject[]): readonly (PaperColor | 'none')[] {
  return objects.some(({ kind }) => paper.has(kind)) ? paperColors : ['none', ...paperColors];
}

export function strokesFor(objects: readonly BoardObject[]): readonly (InkColor | 'none')[] {
  return objects.some(({ kind }) => lines.has(kind)) ? inkColors : ['none', ...inkColors];
}
