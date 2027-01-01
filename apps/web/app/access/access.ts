import { includesRight, rightSchema, type AccessSource, type Id, type Right } from '@zukumi/model';
import type {
  AccessList,
  AccessRequests,
  EntrySeen,
  LinkRight,
  PersonRef,
} from '@zukumi/model/service';
import { nameMatcher } from '../comments/comment-draft';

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

/** For the server, which refuses a change if somebody else was faster. `null` stands for no entry. */
export function entrySeen(entry: Right | null | undefined): Required<EntrySeen> {
  return { before: entry ?? 'no_entry' };
}

/** What makes a difference for somebody. An entry never lowers what a link gives, except to nothing. */
export function rightsToGive({
  source,
  right,
  linkRight,
}: Pick<AccessEntry, 'source' | 'right' | 'linkRight'>): Right[] {
  const byLink = linkRight ?? (source === 'link' ? right : null);
  const least = byLink === null ? 0 : givenRights.indexOf(byLink);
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

/** Everyone whose name fits what was typed, or all without a question. */
export function personsMatching(
  persons: readonly PersonRef[],
  typed: string,
  nameOf: (person: PersonRef) => string,
): PersonRef[] {
  const matches = nameMatcher(typed.trim());
  return persons.filter((person) => matches(nameOf(person)));
}

/** Names can look like an address as well, but whoever types one means the address. */
export function isAddress(typed: string): boolean {
  return typed.includes('@');
}

/** The one picked from the list, or the only one with exactly this name. */
export function personMeant(
  persons: readonly PersonRef[],
  picked: PersonRef | undefined,
  typed: string,
  nameOf: (person: PersonRef) => string,
): PersonRef | undefined {
  const wanted = typed.trim();
  const named = persons.filter((person) => nameOf(person) === wanted);
  const chosen = named.find(({ id }) => id === picked?.id);
  if (chosen !== undefined || isAddress(typed) || named.length > 1) return chosen;
  return named[0];
}

/** Requests of people who have not got access another way since. */
export function openRequests(
  requests: AccessRequests['requests'],
  entries: readonly AccessEntry[],
): AccessRequests['requests'] {
  const admitted = new Set(
    entries.filter(({ right }) => right !== 'none').map(({ person }) => person.id),
  );
  return requests.filter(({ person }) => !admitted.has(person.id));
}

/** What the list shows until the server has answered with the exact state. */
export function withRight(
  entries: readonly AccessEntry[],
  person: PersonRef,
  right: Right,
): AccessEntry[] {
  const former = entries.find((entry) => entry.person.id === person.id);
  const { canReturn = true, staysWithoutEntry = false, linkRight = null } = former ?? {};
  const kept = { canReturn, staysWithoutEntry, linkRight };
  const isRaised = right !== 'none' && linkRight !== null && !includesRight(right, linkRight);
  const now = isRaised
    ? ({ right: linkRight, source: 'link' } as const)
    : ({ right, source: 'board_entry' } as const);
  return [...withoutEntry(entries, person.id), { person, entry: right, ...now, ...kept }];
}

/** What a link still allows after a change that was meant to leave less. */
export function leftByLink(
  current: Pick<AccessEntry, 'right' | 'linkRight'> | undefined,
  wanted: Right | null,
): LinkRight | null {
  if (current === undefined || current.linkRight === null || current.right === 'none') return null;
  return wanted !== null && includesRight(wanted, current.linkRight) ? null : current.linkRight;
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
