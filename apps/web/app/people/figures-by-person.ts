import type { DocumentView, Id, ObjectOf } from '@zukumi/model';

export type Figure = ObjectOf<'person_figure'>;

/** One figure of everybody who has some, the one that came last. */
export function figuresByPerson(view: DocumentView): Map<Id, Figure> {
  const figures = new Map<Id, Figure>();
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object?.kind !== 'person_figure') continue;
    figures.set(object.props.person, object);
  }
  return figures;
}
