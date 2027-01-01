import type { Id } from '@zukumi/model';
import type { StoredHiddenNote } from './hidden-storage';

/** Names the tab that takes care of the draft. Missing in what older pages have left. */
export interface StoredDraft extends StoredHiddenNote {
  readonly tab?: Id;
}

export interface Place {
  readonly place: Id;
  readonly stored: StoredDraft;
}

interface SortedOut {
  /** One draft of each note. The server has to decide about it before the next one comes. */
  readonly first: readonly Place[];
  /** Drafts somebody has gone on from. Their text is part of a later one. */
  readonly continued: readonly Place[];
}

/** Drafts of closed tabs go first, because nobody else sends them. */
export function sortedOut(places: readonly Place[], isOpen: (tab: Id) => boolean): SortedOut {
  const continued = places.filter(({ stored }, index) =>
    places.some((other, position) => isContinued(stored, other.stored, position > index)),
  );
  const isWaitingElsewhere = ({ stored: { tab } }: Place): boolean =>
    tab !== undefined && isOpen(tab);
  const rest = places
    .filter((place) => !continued.includes(place))
    .toSorted((a, b) => Number(isWaitingElsewhere(a)) - Number(isWaitingElsewhere(b)));
  const seen = new Set<Id>();
  const first = rest.filter(({ stored: { draft } }) => {
    const isNew = !seen.has(draft.id);
    seen.add(draft.id);
    return isNew;
  });
  return { first, continued };
}

/** Whether the text of a draft is part of the other one. Of two copies, only the later one stays. */
export function isContinued(
  { draft, origin }: StoredDraft,
  other: StoredDraft,
  isLater = true,
): boolean {
  if (origin === undefined || other.origin === undefined || draft.id !== other.draft.id) {
    return false;
  }
  const { writer, after } = other.origin;
  const { version } = other.draft;
  if (writer !== origin.writer) {
    return after?.writer === origin.writer && draft.version <= after.version;
  }
  return draft.version < version || (draft.version === version && isLater);
}
