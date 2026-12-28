type NameOf<Shape> = keyof Shape & string;

/** Looks whether the object has the name, so nobody has to claim it. */
export function hasName<Shape extends object>(
  shape: Shape,
  name: PropertyKey,
): name is keyof Shape {
  return Object.hasOwn(shape, name);
}

/** The names of an object, with the type the object gives them. */
export function keysOf<Shape extends object>(shape: Shape): NameOf<Shape>[] {
  return Object.keys(shape).filter((name): name is NameOf<Shape> => hasName(shape, name));
}

/** The names with their values. */
export function pairsOf<Shape extends object>(
  shape: Shape,
): (readonly [name: NameOf<Shape>, value: Shape[NameOf<Shape>]])[] {
  return keysOf(shape).map((name) => [name, shape[name]]);
}

/** Whether none is missing. The names have to be all of the finished object. */
export function hasEvery<Shape extends object>(
  part: Partial<Shape>,
  names: readonly (keyof Shape)[],
): part is Shape {
  return names.every((name) => Object.hasOwn(part, name));
}

/** An object with a value for each of the names. */
export function recordOf<Name extends string, Value>(
  names: readonly Name[],
  valueFor: (name: Name, index: number) => Value,
): Record<Name, Value> {
  const record: Partial<Record<Name, Value>> = {};
  for (const [index, name] of names.entries()) {
    Object.assign(record, { [name]: valueFor(name, index) });
  }
  if (!hasEvery(record, names)) throw new Error('A name got no value');
  return record;
}

/** A copy that lacks some of the names. */
export function without<Shape extends object, Name extends PropertyKey>(
  shape: Shape,
  ...names: readonly Name[]
): Omit<Shape, Name> {
  const copy = { ...shape };
  for (const name of names) Reflect.deleteProperty(copy, name);
  return copy;
}
