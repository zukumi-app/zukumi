import type { Engine, Figure, Portrait } from '@zukumi/engine';
import { assigneesOf, type DocumentView, type Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { figuresByPerson } from './figures-by-person';
import { initialsOf } from './initials';

export type Shown = NonNullable<Parameters<Engine['update']>[0]['figures']>;

function peopleInCharge(view: DocumentView): Id[] {
  return [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    return object === undefined ? [] : assigneesOf(object);
  });
}

interface Drawn {
  nameOf: (person: PersonRef) => string;
  portraitOf: (person: PersonRef) => Portrait | null;
}

/** Whether the canvas has nothing to draw again. */
export function areSameFigures(before: Shown, after: Shown): boolean {
  return (
    before.size === after.size &&
    [...after].every(([account, { label, initials, picture, color, isHere }]) => {
      const known = before.get(account);
      return (
        known?.label === label &&
        known.initials === initials &&
        known.picture?.key === picture?.key &&
        known.color === color &&
        known.isHere === isHere
      );
    })
  );
}

/** A person as a file shows them, by their initials. It leaves the house, and presence passes. */
export function figureInFile(figure: Figure | undefined): Figure | null {
  return figure === undefined ? null : { ...figure, label: '', picture: null, isHere: false };
}

/**
 * What the canvas says about everybody who has a figure or could get one, as a preview shows it too:
 * those who are here, and those whose name can be pulled off something. Unknown people are left out.
 */
export function shownFigures(
  view: DocumentView,
  present: readonly PersonRef[],
  find: (account: Id) => PersonRef | null,
  { nameOf, portraitOf }: Drawn,
): Shown {
  const here = new Map(present.map((person) => [person.id, person]));
  const accounts = new Set([
    ...figuresByPerson(view).keys(),
    ...here.keys(),
    ...peopleInCharge(view),
  ]);
  const shown = [...accounts].flatMap((account): (readonly [Id, Figure])[] => {
    const isHere = here.has(account);
    const person = here.get(account) ?? find(account);
    if (person === null) return [];
    const label = nameOf(person);
    // Whoever has deleted the account keeps the circle, but nothing that tells who it was.
    if (person.label?.startsWith('former') === true) {
      return [[account, { label, initials: '', picture: null, color: null, isHere }]];
    }
    const initials = initialsOf(person.name);
    const { color } = person;
    return [[account, { label, initials, picture: portraitOf(person), color, isHere }]];
  });
  return new Map(shown);
}
