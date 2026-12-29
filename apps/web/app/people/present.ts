import type { Id, PresentPerson } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';

/** A usual team is seen completely. With more people the number of the others takes the last place. */
export const mostAtOnce = 8;

/** CSS pixels, as the figures overlap each other. */
const header = { padding: 8, first: 32, next: 21, rest: 36 };

/** How many figures the header shows in this width, always the first of them. */
export function figuresInHeader(total: number, width: number): number {
  const widthOf = (count: number): number =>
    header.padding + header.first + (count - 1) * header.next;
  if (total <= mostAtOnce && widthOf(total) <= width) return total;
  const room = Math.floor((width - header.rest - widthOf(1)) / header.next) + 1;
  return Math.max(1, Math.min(room, total - 1, mostAtOnce - 1));
}

/** The own person first and all others by name, so that everybody always stands in the same place. */
export function ownFirst(
  people: readonly PersonRef[],
  own: Id,
  nameOf: (person: PersonRef) => string,
  language: string | undefined,
): PersonRef[] {
  const place = ({ id }: PersonRef): number => (id === own ? 0 : 1);
  return people.toSorted((a, b) => {
    const apart = place(a) - place(b);
    if (apart !== 0) return apart;
    return nameOf(a).localeCompare(nameOf(b), language, { numeric: true });
  });
}

/** Everyone on the board once, no matter how many tabs they have open. The own person is left out. */
export function presentPersons(people: readonly PresentPerson[], own: Id): PersonRef[] {
  const persons = new Map<Id, PersonRef>();
  for (const { account: id, name, color, label, picture } of people) {
    if (id === own) continue;
    persons.set(id, { id, name, color, label, ...(picture !== undefined && { picture }) });
  }
  return [...persons.values()];
}
