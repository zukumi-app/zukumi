import { type BoardObject, type BoardState } from '../objects.ts';
import { can, type Right } from '../rights.ts';
import { type ServerOperation } from '../server-change.ts';
import { type TransactionRule } from './rule.ts';

/** Protected objects stay as they are, except for people who may also protect and release them. */
export function protectionRule(right: Right): TransactionRule {
  const mayProtect = can(right, 'protect');
  return ({ before, after, isOnlyArranged }) => {
    return (isProtected(before) || isProtected(after)) && !mayProtect && !isOnlyArranged
      ? 'protected'
      : null;
  };
}

/** The same for what the server does on behalf of a person, where no rules are asked. */
export function changesProtected(
  { objects }: BoardState,
  operations: readonly ServerOperation[],
): boolean {
  return operations.some((operation) =>
    operation.op === 'put'
      ? isProtected(operation.object) || isProtected(objects.get(operation.object.id))
      : isProtected(objects.get(operation.object)),
  );
}

function isProtected(object: Pick<BoardObject, 'props'> | undefined): boolean {
  return object?.props.protected === true;
}
