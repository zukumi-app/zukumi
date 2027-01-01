import type { Assignable, Id } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';
import type { InjectionKey } from 'vue';
import { nameMatcher } from '../comments/comment-draft';
import { isInCharge, isRefused, peopleToChoose } from './changing-assignee';

/** Lets fields for other words put somebody in charge whose name has been typed there. */
export interface AssigningByName {
  isOffered: () => boolean;
  /** Everybody who is here, the own person first. */
  present: () => readonly PersonRef[];
  loadPeople: () => Promise<PeopleOnBoard>;
  assign: (person: Id, objects: readonly Id[]) => void;
}

export const assigningByName: InjectionKey<AssigningByName> = Symbol('assigning by name');

/** More would push away what belongs to the field. */
const mostOffered = 3;

/** Whose name begins like the typed text, without those who take care of all the objects already. */
export function meantPeople(
  typed: string,
  objects: readonly Assignable[],
  { present, onBoard }: { present: readonly PersonRef[]; onBoard: PeopleOnBoard },
  nameOf: (person: PersonRef) => string,
): PersonRef[] {
  const wanted = typed.trim();
  if (wanted === '') return [];
  const fits = nameMatcher(wanted);
  const { here, away } = peopleToChoose(objects, present, onBoard);
  return [...here, ...away]
    .filter((person) => fits(nameOf(person)))
    .filter(({ id }) => !isInCharge(id, objects) && !isRefused(id, objects))
    .slice(0, mostOffered);
}
