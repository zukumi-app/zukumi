/** What JSON holds is unknown until somebody has looked. */
export type Guard<Expected> = (value: unknown) => value is Expected;

export const isText: Guard<string> = (value) => typeof value === 'string';
export const isNumber: Guard<number> = (value) => typeof value === 'number';
export const isRecord: Guard<Readonly<Record<string, unknown>>> = (
  value,
): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether all names are there. What they hold is not looked at. */
export function hasAll<Shape>(
  value: unknown,
  names: readonly (keyof Shape & string)[],
): value is Shape {
  return isRecord(value) && names.every((name) => name in value);
}

export function listOf<Item>(isItem: Guard<Item>): Guard<readonly Item[]> {
  return (value): value is readonly Item[] => Array.isArray(value) && value.every(isItem);
}

export function recordOf<Item>(isItem: Guard<Item>): Guard<Readonly<Record<string, Item>>> {
  return (value): value is Readonly<Record<string, Item>> =>
    isRecord(value) && Object.values(value).every(isItem);
}

/** Refuses everything that does not look as expected, and names it. */
export function parseJson<Expected>(
  json: string,
  isExpected: Guard<Expected>,
  what: string,
): Expected {
  const value: unknown = JSON.parse(json);
  if (!isExpected(value)) throw new Error(`${what} does not look as expected`);
  return value;
}
