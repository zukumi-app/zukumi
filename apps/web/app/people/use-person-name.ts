import type { PersonRef } from '@zukumi/model/service';
import { shortName } from './short-name';

type Named = Pick<PersonRef, 'name' | 'label'>;

/** The same for little room. Whoever has no name of their own keeps the words that stand for it. */
export function useShortName(): (person: Named, others: Iterable<Named>) => string {
  const personName = usePersonName();
  return (person, others) => {
    if (person.name === null) return personName(person);
    const names = [...others].flatMap(({ name }) => name ?? []);
    return personName({ ...person, name: shortName(person.name, names) });
  };
}

/** The name as everyone has to see it: guests without an account never look like members. */
export function usePersonName(): (person: Pick<PersonRef, 'name' | 'label'>) => string {
  const text = useText();
  return ({ name, label }) => {
    if (label === 'former_member') return text('people.formerMember');
    if (name === null) return text('guest.unnamed');
    return label === null ? name : text('guest.named', { name });
  };
}
