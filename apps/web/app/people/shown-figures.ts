import type { Engine } from '@zukumi/engine';
import { type DocumentView, type Id, isAssignable } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { figuresByPerson } from './figures-by-person';

export type Shown = NonNullable<Parameters<Engine['update']>[0]['figures']>;

function peopleInCharge(view: DocumentView): Id[] {
  return [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    if (object === undefined || !isAssignable(object)) return [];
    return object.props.assignee ?? [];
  });
}

/** Whether the canvas has nothing to draw again. */
export function areSameFigures(before: Shown, after: Shown): boolean {
  return (
    before.size === after.size &&
    [...after].every(([account, { label, remark, color, isHere }]) => {
      const known = before.get(account);
      return (
        known?.label === label &&
        known.remark === remark &&
        known.color === color &&
        known.isHere === isHere
      );
    })
  );
}

/**
 * What the canvas says about everybody who has a figure or could get one, as a preview shows it too:
 * those who are here, and those whose name can be pulled off something. Unknown people are left out.
 */
export function shownFigures(
  view: DocumentView,
  present: readonly PersonRef[],
  find: (account: Id) => PersonRef | null,
  words: { name: (person: PersonRef) => string; readonly away: string },
): Shown {
  const here = new Map(present.map((person) => [person.id, person]));
  const accounts = new Set([
    ...figuresByPerson(view).keys(),
    ...here.keys(),
    ...peopleInCharge(view),
  ]);
  const shown = [...accounts].flatMap((account) => {
    const isHere = here.has(account);
    const person = here.get(account) ?? find(account);
    if (person === null) return [];
    const label = words.name(person);
    const remark = isHere ? '' : words.away;
    // Whoever has deleted the account keeps the figure, but nothing that tells who it was.
    const color = person.label?.startsWith('former') === true ? null : person.color;
    return [[account, { label, remark, color, isHere }] as const];
  });
  return new Map(shown);
}
