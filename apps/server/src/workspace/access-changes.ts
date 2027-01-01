import { rightSchema, type Id, type Right } from '@zukumi/model';

/** The right of everybody who may open a board. */
export type Readers = ReadonlyMap<Id, Right>;

interface AccessChanges {
  readonly gain: readonly Id[];
  readonly lose: readonly Id[];
  /** Who keeps access with another right, together for each change of the right. */
  readonly shifts: readonly Shift[];
}

interface Shift {
  readonly before: Right;
  readonly after: Right;
  readonly people: readonly Id[];
}

/** Compares who may open a board, and what they may do there. */
export function accessChanges(before: Readers, after: Readers): AccessChanges {
  return {
    gain: [...after.keys()].filter((id) => !before.has(id)),
    lose: [...before.keys()].filter((id) => !after.has(id)),
    shifts: shiftsBetween(before, after),
  };
}

function shiftsBetween(before: Readers, after: Readers): Shift[] {
  const pairs = rightSchema.options.flatMap((old) =>
    rightSchema.options.filter((right) => right !== old).map((right) => [old, right] as const),
  );
  return pairs.flatMap(([old, right]) => {
    const people = [...before.keys()].filter(
      (id) => before.get(id) === old && after.get(id) === right,
    );
    return people.length === 0 ? [] : [{ before: old, after: right, people }];
  });
}
