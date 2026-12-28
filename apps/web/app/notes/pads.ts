import type { Badge } from '@zukumi/engine';
import {
  countTaken,
  takingRefusal,
  type DocumentView,
  type Id,
  type ObjectOf,
} from '@zukumi/model';

export type Pad = ObjectOf<'pad'>;

function padsOn(view: DocumentView): Pad[] {
  return [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    return object?.kind === 'pad' ? [object] : [];
  });
}

/**
 * Pads the person can take nothing from. Incognito that includes personal ones, because a note beside
 * them would show who has written it.
 */
export function closedPads(view: DocumentView, own: Id, isIncognito: boolean): ReadonlySet<Id> {
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  return new Set(
    padsOn(view)
      .filter(
        (pad) =>
          (isIncognito && pad.props.assignee !== null) ||
          takingRefusal(pad, own, () => countTaken(objects, pad.id, own)) !== null,
      )
      .map(({ id }) => id),
  );
}

/** Tells whom a personal pad belongs to. */
export function padBadges(
  view: DocumentView,
  own: Id,
  nameOf: (person: Id) => string | null,
): Badge[] {
  return padsOn(view).flatMap(({ id, props: { assignee } }) => {
    const name = assignee === null ? null : nameOf(assignee);
    return name === null
      ? []
      : [{ object: id, corner: 'left', text: name, isStrong: assignee === own }];
  });
}
