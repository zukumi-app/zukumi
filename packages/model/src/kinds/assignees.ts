import { z } from 'zod';
import type { Id } from '../base.ts';
import { limits } from '../limits.ts';
import {
  entriesOf,
  rankedShape,
  type CollectionDefinition,
  type EntryProps,
  type Ranked,
} from './definition.ts';

/** Everybody who takes care of an object, each an entry with the id of the person. */
export const assigneeEntries = {
  assignees: { entry: z.strictObject(rankedShape), most: limits.assigneesPerObject },
} as const satisfies Record<string, CollectionDefinition>;

export interface AssignedProps extends EntryProps<'assignees', Ranked> {
  /** One person, from before there could be several. Everybody else is an entry. */
  assignee: Id | null;
}

const prefix = 'assignees/';

export function assigneeProperty(person: Id): `assignees/${string}` {
  return `${prefix}${person}`;
}

/** Whether the property names somebody who takes care of the object, or has done so. */
export function isAssigneeProperty(name: string): boolean {
  return name.startsWith(prefix);
}

/** In the order in which they were added, each of them once. */
export function assignedPeople(props: AssignedProps): readonly Id[] {
  const added = entriesOf(props, 'assignees').map(({ id }) => id);
  return props.assignee === null ? added : [...new Set([props.assignee, ...added])];
}
