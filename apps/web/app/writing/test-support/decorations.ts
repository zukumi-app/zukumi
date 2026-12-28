/** What a decoration puts on the page. The types of the library keep it to themselves. */
export function attributesOf(decoration: object): Partial<Record<string, string>> {
  const type: unknown = Reflect.get(decoration, 'type');
  if (typeof type !== 'object' || type === null) return {};
  const attributes: unknown = Reflect.get(type, 'attrs');
  if (typeof attributes !== 'object' || attributes === null) return {};
  return Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [name, String(value)]),
  );
}
