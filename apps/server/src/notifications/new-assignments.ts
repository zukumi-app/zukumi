import type { BoardState, Entry, Id, Seq } from '@zukumi/model';

export interface Assignment {
  readonly person: Id;
  readonly object: Id;
}

/**
 * Who has been made responsible for something by somebody else. The last change of an object counts.
 * What comes back or was brought along belonged to the person before.
 */
export function newAssignments(
  entries: readonly Entry[],
  before: BoardState,
  actors: ReadonlyMap<Seq, Id>,
): Assignment[] {
  const latest = new Map<Id, { person: unknown; actor: Id | undefined }>();
  for (const { seq, operations } of entries) {
    for (const operation of operations) {
      if (operation.op === 'delete') latest.delete(operation.object);
      if (operation.op !== 'set' || !('assignee' in operation.props)) continue;
      latest.set(operation.object, { person: operation.props['assignee'], actor: actors.get(seq) });
    }
  }
  return [...latest].flatMap(([object, { person, actor }]) => {
    if (typeof person !== 'string' || actor === undefined || actor === person) return [];
    const props = before.objects.get(object)?.props;
    const isKnown = props !== undefined && 'assignee' in props && props.assignee === person;
    return isKnown ? [] : [{ person, object }];
  });
}
