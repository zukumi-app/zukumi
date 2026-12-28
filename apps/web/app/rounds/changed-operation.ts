import type { ObjectOf, SentOperation, WritableProps } from '@zukumi/model';

/** A change that carries properties of an object. */
export type PropsOperation = Extract<SentOperation, { readonly op: 'create' | 'set' }>;

export function hasProps(operation: SentOperation): operation is PropsOperation {
  return operation.op === 'create' || operation.op === 'set';
}

/** The same change with some other properties, which have to suit the kind of the object. */
export function withProps<Change extends PropsOperation>(
  operation: Change,
  props: Partial<Pick<Change['props'], keyof Change['props']>>,
): Change {
  return { ...operation, props: { ...operation.props, ...props } };
}

/** The properties of a note without those only the server sets. */
export function writableProps(props: ObjectOf<'note'>['props']): WritableProps<'note'> {
  return without(props, 'author', 'imported');
}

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
function without<Whole extends object, Name extends keyof Whole & string>(
  whole: Whole,
  ...names: readonly Name[]
): Omit<Whole, Name> {
  const left: readonly string[] = names;
  const copy = Object.fromEntries(Object.entries(whole).filter(([name]) => !left.includes(name)));
  if (!isRest(copy, whole, names)) throw new Error('The copy lacks another field');
  return copy;
}
