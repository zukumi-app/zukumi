import { assigneesOf, createdObject, isAssignable, type Id, type Operation } from '@zukumi/model';
import { addedAssignee } from '@zukumi/model/service';
import { withProps } from '../rounds/changed-operation';

/** Who took care of each object that was cut. */
export type InCharge = ReadonlyMap<Id, readonly Id[]>;

/**
 * Creates the copies with the people in charge of their originals. Part of the creation, because a
 * change afterwards would tell everybody of it as something new.
 */
export function withInCharge(
  operations: readonly Operation[],
  copyOf: ReadonlyMap<Id, Id>,
  inCharge: InCharge,
): Operation[] {
  const byCopy = new Map([...inCharge].map(([original, people]) => [copyOf.get(original), people]));
  return operations.map((operation) =>
    operation.op === 'create'
      ? (byCopy.get(operation.object) ?? []).reduce(assigned, operation)
      : operation,
  );
}

function assigned(
  creation: Extract<Operation, { op: 'create' }>,
  person: Id,
): Extract<Operation, { op: 'create' }> {
  const object = createdObject(creation);
  if (!isAssignable(object) || assigneesOf(object).includes(person)) return creation;
  return withProps(creation, addedAssignee(object, person));
}
