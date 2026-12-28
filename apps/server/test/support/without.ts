/** Whether the copy has everything of the whole but these fields. */
function isRest<Whole extends object, Name extends keyof Whole & string>(
  copy: object,
  whole: Whole,
  names: readonly Name[],
): copy is Omit<Whole, Name> {
  const left: readonly string[] = names;
  return Object.keys(whole).every((name) => Object.hasOwn(copy, name) !== left.includes(name));
}

/** A copy that lacks some of the fields. */
export function without<Whole extends object, Name extends keyof Whole & string>(
  whole: Whole,
  ...names: readonly Name[]
): Omit<Whole, Name> {
  const left: readonly string[] = names;
  const copy = Object.fromEntries(Object.entries(whole).filter(([name]) => !left.includes(name)));
  if (!isRest(copy, whole, names)) throw new Error('The copy lacks another field');
  return copy;
}
