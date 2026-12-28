import { currentMe } from './session';

/** For work that takes a while: tells afterwards whether whoever began it is still signed in. */
export function rememberPerson(): () => boolean {
  const person = currentMe.value?.person.id;
  return () => currentMe.value?.person.id === person;
}
