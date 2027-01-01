import { readonly, shallowRef, watch } from 'vue';
import { remember } from '../session/remember';
import { currentMe } from '../session/session';

/** From this number on, teams need a list of their own beside the boards. */
export const manyTeams = 6;

/** They say nothing about the person, and signing out removes them. */
const manyKey = 'zukumi-many-teams';
const anyKey = 'zukumi-any-team';
const heightKey = 'zukumi-teams-height';

const decided = shallowRef<boolean | null>(null);
/**
 * Whether the person has many teams, `null` until that is known. It stays as it is while the page is
 * open, so that nothing moves if a team comes or goes.
 */
export const hasManyTeams = readonly(decided);

watch(
  () => currentMe.value?.person.id,
  () => {
    decided.value = null;
  },
  { flush: 'sync' },
);

/** Many teams last time are taken for granted, so that the page does not have to wait for them. */
export function recallManyTeams(storage: Pick<Storage, 'getItem'>): void {
  if (decided.value === null && storage.getItem(manyKey) !== null) decided.value = true;
}

/** Whether the person had a team last time, so that the page can keep the room for them. */
export function recallAnyTeam(storage: Pick<Storage, 'getItem'>): boolean {
  return storage.getItem(anyKey) !== null;
}

/** Height of the row of teams last time in pixels. In a narrow window it takes several lines. */
export function recallRowHeight(storage: Pick<Storage, 'getItem'>): number {
  return Number(storage.getItem(heightKey) ?? 0);
}

export function keepRowHeight(height: number, storage: Pick<Storage, 'setItem'>): void {
  remember(storage, heightKey, String(height));
}

export function countTeams(count: number, storage: Pick<Storage, 'setItem' | 'removeItem'>): void {
  const isMany = count >= manyTeams;
  decided.value ??= isMany;
  keep(storage, manyKey, isMany);
  keep(storage, anyKey, count > 0);
}

function keep(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  key: string,
  isTrue: boolean,
): void {
  if (isTrue) remember(storage, key, 'yes');
  else storage.removeItem(key);
}
