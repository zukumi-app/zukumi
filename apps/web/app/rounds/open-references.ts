import type { DocumentView, Id, Operation } from '@zukumi/model';

/**
 * Takes everything out of open changes that names a hidden note. What cannot be without it, like a
 * connector to the note, does not come into being for anybody.
 */
export function withoutHidden(
  operations: readonly Operation[],
  isHidden: (id: Id) => boolean,
): readonly Operation[] {
  const gone = new Set(
    operations.flatMap((operation) =>
      operation.op === 'create' && names(operation.props, isHidden) ? [operation.object] : [],
    ),
  );
  return operations.flatMap((operation) => {
    if (gone.has(operation.object)) return [];
    if (operation.op !== 'set') return [operation];
    return withProps(operation, ([, value]) => !names(value, isHidden));
  });
}

/** A group whose other members are hidden would tell that they are there. */
export function withoutLoneGroups(
  operations: readonly Operation[],
  board: DocumentView,
): readonly Operation[] {
  const groupsOf = new Map([...board.ids()].map((id) => [id, groupsIn(board.get(id)?.props)]));
  for (const operation of operations) {
    if ('props' in operation && 'groups' in operation.props) {
      groupsOf.set(operation.object, groupsIn(operation.props));
    }
  }
  const members = Map.groupBy([...groupsOf.values()].flat(), (group) => group);
  return operations.map((operation) => {
    if (operation.op !== 'create' && operation.op !== 'set') return operation;
    const groups = groupsIn(operation.props);
    const left = groups.filter((group) => (members.get(group)?.length ?? 0) > 1);
    if (left.length === groups.length) return operation;
    return { ...operation, props: { ...operation.props, groups: left } } as Operation;
  });
}

function groupsIn(props: object = {}): readonly Id[] {
  const { groups } = props as { groups?: readonly Id[] };
  return groups ?? [];
}

function names(value: unknown, isHidden: (id: Id) => boolean): boolean {
  if (typeof value === 'string') return isHidden(value);
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).some((each) => names(each, isHidden));
}

function withProps(
  operation: Extract<Operation, { op: 'set' }>,
  isKept: (entry: [string, unknown]) => boolean,
): Operation[] {
  const entries = Object.entries(operation.props);
  const kept = entries.filter(isKept);
  if (kept.length === entries.length) return [operation];
  return kept.length === 0 ? [] : [{ ...operation, props: Object.fromEntries(kept) } as Operation];
}
