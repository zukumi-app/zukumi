import { rightSchema, type AccessSource, type Id, type Right } from '@zukumi/model';
import type { AccessList, PersonRef } from '@zukumi/model/service';

export type AccessEntry = AccessList['entries'][number];

/** The least first. `none` also keeps out somebody with a link. */
export const givenRights = rightSchema.options;
/** For somebody new. Whoever has no access needs no entry for that. */
export const invitedRights = rightSchema.exclude(['none']).options;

function byName(language: string): (a: PersonRef, b: PersonRef) => number {
  const { compare } = new Intl.Collator(language, { numeric: true });
  return (a, b) => compare(a.name ?? '', b.name ?? '');
}

/** Everybody who is listed on their own. The owner of a personal board has a line of its own. */
export function listedEntries(
  entries: readonly AccessEntry[],
  owner: Id | undefined,
  language: string,
): AccessEntry[] {
  const compare = byName(language);
  return entries
    .filter(({ person }) => person.id !== owner && person.label === null)
    .toSorted((a, b) => compare(a.person, b.person));
}

const fixedSources: ReadonlySet<AccessSource> = new Set(['owner', 'administration', 'team_role']);

/** An entry changes nothing for owners and administrators. */
export function isFixed({ source }: Pick<AccessEntry, 'source'>): boolean {
  return fixedSources.has(source);
}

/** What makes a difference for somebody. An entry never lowers what a link gives, except to nothing. */
export function rightsToGive({ source, right }: Pick<AccessEntry, 'source' | 'right'>): Right[] {
  const least = source === 'link' ? givenRights.indexOf(right) : 0;
  return givenRights.filter((each, position) => each === 'none' || position >= least);
}

/** Everyone who could still get access. */
export function withoutAccess(
  persons: readonly PersonRef[],
  known: readonly Id[],
  language: string,
): PersonRef[] {
  const ids = new Set(known);
  return persons.filter(({ id }) => !ids.has(id)).toSorted(byName(language));
}

/** What the list shows until the server has answered with the exact state. */
export function withRight(
  entries: readonly AccessEntry[],
  person: PersonRef,
  right: Right,
): AccessEntry[] {
  const former = entries.find((entry) => entry.person.id === person.id);
  const { canReturn = true, staysWithoutEntry = false } = former ?? {};
  const entry = { entry: right, source: 'board_entry', canReturn, staysWithoutEntry } as const;
  return [...withoutEntry(entries, person.id), { person, right, ...entry }];
}

/** Whether a change takes away access that nobody can give back. */
export function isFinal(
  { canReturn, staysWithoutEntry, right }: AccessEntry,
  now: Right | null,
): boolean {
  if (canReturn || right === 'none') return false;
  return now === 'none' || (now === null && !staysWithoutEntry);
}

export function withoutEntry(entries: readonly AccessEntry[], person: Id): AccessEntry[] {
  return entries.filter((entry) => entry.person.id !== person);
}
