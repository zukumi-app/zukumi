/** All texts of a language by their full key, such as "board.kind.note". */
export type TextsByKey = ReadonlyMap<string, string>;

export function textsByKey(texts: unknown, prefix = ''): TextsByKey {
  if (typeof texts === 'string') return new Map([[prefix, texts]]);
  if (typeof texts !== 'object' || texts === null) return new Map();
  return new Map(
    Object.entries(texts).flatMap(([name, value]) => [
      ...textsByKey(value, prefix === '' ? name : `${prefix}.${name}`),
    ]),
  );
}

/** Puts texts into the order and shape of the source. A gap in a list stays visible. */
export function treeOf(source: unknown, texts: TextsByKey, prefix = ''): unknown {
  if (typeof source !== 'object' || source === null) return texts.get(prefix);
  const inside = (name: string) => (prefix === '' ? name : `${prefix}.${name}`);
  if (Array.isArray(source)) {
    const items = source.map(
      (item: unknown, index) => treeOf(item, texts, inside(String(index))) ?? null,
    );
    return items.every((item) => item === null) ? undefined : items;
  }
  const entries = Object.entries(source)
    .map(([name, value]) => [name, treeOf(value, texts, inside(name))] as const)
    .filter(([, value]) => value !== undefined);
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}
