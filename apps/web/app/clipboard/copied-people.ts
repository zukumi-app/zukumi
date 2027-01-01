import type { BoardObject, DocumentView, Id } from '@zukumi/model';

/** Whom each figure stands for that the clipboard has taken last. */
export type CopiedPeople = ReadonlyMap<Id, Id>;

export function peopleIn(objects: readonly BoardObject[]): CopiedPeople {
  return new Map(
    objects.flatMap(({ id, kind, props }): [Id, Id][] =>
      kind === 'person_figure' ? [[id, props.person]] : [],
    ),
  );
}

/**
 * Gives the figures of a clip their people back. The board itself knows them best, but what has been
 * cut is gone from it. A figure nobody knows any more stays out.
 */
export function withCopiedPeople(
  objects: readonly BoardObject[],
  view: DocumentView | undefined,
  copied: CopiedPeople,
): BoardObject[] {
  const named = objects.flatMap((object): BoardObject[] => {
    if (object.kind !== 'person_figure') return [object];
    const original = view?.get(object.id);
    const known = original?.kind === 'person_figure' ? original.props.person : undefined;
    const person = known ?? copied.get(object.id);
    return person === undefined ? [] : [{ ...object, props: { ...object.props, person } }];
  });
  const there = new Set(named.map(({ id }) => id));
  return withoutLinesTo(
    objects.filter(({ id }) => !there.has(id)),
    named,
  );
}

/** Figures stand for people of their own board. */
export function withoutFigures(objects: readonly BoardObject[]): BoardObject[] {
  return withoutLinesTo(
    objects.filter(({ kind }) => kind === 'person_figure'),
    objects.filter(({ kind }) => kind !== 'person_figure'),
  );
}

/** A connector to a figure that stays out would lead nowhere. */
function withoutLinesTo(
  figures: readonly BoardObject[],
  objects: readonly BoardObject[],
): BoardObject[] {
  const out = new Set<Id | null>(figures.map(({ id }) => id));
  return objects.filter(
    ({ kind, props }) =>
      kind !== 'connector' || !(out.has(props.start.object) || out.has(props.end.object)),
  );
}
