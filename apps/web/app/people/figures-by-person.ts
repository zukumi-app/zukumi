import type { DocumentView, Id, ObjectOf } from '@zukumi/model';

export type Figure = ObjectOf<'person_figure'>;

/** All figures of the board by the person they stand for. */
export function figuresByPerson(view: DocumentView): Map<Id, Figure> {
  const figures = new Map<Id, Figure>();
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object?.kind !== 'person_figure') continue;
    figures.set(object.props.person, object);
  }
  return figures;
}
