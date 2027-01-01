import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { nameMatcher } from '../comments/comment-draft';
import type { PeopleToChoose } from './assigning';
import { ownFirst } from './present';
import { usePersonName } from './use-person-name';

export interface PeopleSearch {
  readonly query: ShallowRef<string>;
  /** Who fits, or everybody without a question. Both in the order of their names, the own person first. */
  readonly found: ComputedRef<PeopleToChoose>;
  readonly count: ComputedRef<number>;
  readonly isAsked: ComputedRef<boolean>;
}

/** Finds people by the beginning of their first or last name. */
export function usePeopleSearch(people: () => PeopleToChoose, own: () => Id): PeopleSearch {
  const personName = usePersonName();
  const formats = useFormats();
  const query = shallowRef('');
  const wanted = computed(() => query.value.trim());
  const matches = computed(() => nameMatcher(wanted.value));

  function fitting(all: readonly PersonRef[]): PersonRef[] {
    const matching = all.filter((person) => matches.value(personName(person)));
    return ownFirst(matching, own(), personName, formats.value);
  }
  const found = computed(() => ({ here: fitting(people().here), away: fitting(people().away) }));

  return {
    query,
    found,
    count: computed(() => found.value.here.length + found.value.away.length),
    isAsked: computed(() => wanted.value !== ''),
  };
}
