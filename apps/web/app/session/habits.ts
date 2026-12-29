import type { Id } from '@zukumi/model';
import { currentMe } from './session';

/**
 * Keeps what the signed-in person is used to under their name, so that nobody else at this browser takes
 * it over, also if the session has only run out.
 */
export const ownHabits: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: (key) => {
    const person = currentMe.value?.person.id;
    return person === undefined ? null : localStorage.getItem(habitName(key, person));
  },
  setItem: (key, value) => {
    const person = currentMe.value?.person.id;
    if (person !== undefined) localStorage.setItem(habitName(key, person), value);
  },
};

export function habitName(key: string, person: Id): string {
  return `${key}/${person}`;
}
