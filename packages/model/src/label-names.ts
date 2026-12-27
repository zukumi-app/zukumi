import { foldText } from './fold-text.ts';
import { type ObjectOf } from './objects.ts';

/** Labels of an object, without regard to capitals or accents each of them once. */
export function labelNamesOf({
  props,
}: Pick<ObjectOf<'note'> | ObjectOf<'card'>, 'props'>): string[] {
  const labels = Object.entries(props).flatMap(([name, value]) =>
    name.startsWith('labels/') && typeof value === 'string' ? [value] : [],
  );
  return uniqueLabels(labels);
}

export function uniqueLabels(labels: readonly string[]): string[] {
  const known = new Map<string, string>();
  for (const label of labels) {
    const { folded } = foldText(label);
    if (!known.has(folded)) known.set(folded, label);
  }
  return [...known.values()];
}
