import {
  isEmptyDraft,
  plainText,
  type DocumentView,
  type KeptText,
  type ObjectOf,
} from '@zukumi/model';
import type { StoredHiddenNote } from './hidden-storage';

export type LateStep =
  /** Everything the person wrote is in view, or there is nothing to show. */
  | { readonly type: 'nothing' }
  /** Nobody has touched the revealed version, so the latest one takes its place. */
  | { readonly type: 'replace'; readonly note: ObjectOf<'note'> }
  | { readonly type: 'delete' }
  | { readonly type: 'keep'; readonly cause: KeptText['cause'] }
  /** Only the person can tell whether a single late note may appear. */
  | { readonly type: 'ask' };

/** What to do with a version that has reached the server after the reveal. */
export function lateStep(note: StoredHiddenNote, board: DocumentView): LateStep {
  const { draft, names, wasSaved, addedAs } = note;
  // The answer to an earlier attempt to add it may have been lost.
  if (addedAs !== null && board.get(addedAs) !== undefined) return { type: 'nothing' };
  const isEmpty = isEmptyDraft(draft);
  const isRevealed = wasSaved || board.get(draft.id) !== undefined;
  if (isEmpty && !isRevealed) return { type: 'nothing' };
  if (!isEmpty && isInView(note, board)) return { type: 'nothing' };
  // A change of a note right after somebody has come back would show who has written it.
  if (names !== 'shown') return { type: 'ask' };
  const revealed = board.get(draft.id);
  if (revealed?.kind === 'note') {
    if (Object.hasOwn(revealed.changedSeqs, 'text:text')) {
      return isEmpty ? { type: 'nothing' } : { type: 'keep', cause: 'changed' };
    }
    return isEmpty ? { type: 'delete' } : { type: 'replace', note: revealed };
  }
  if (isEmpty) return { type: 'nothing' };
  return wasSaved ? { type: 'keep', cause: 'deleted' } : { type: 'ask' };
}

/**
 * The answer of the server may have been lost although it had saved the version. Anonymous notes have
 * new ids, so only their text can tell.
 */
function isInView({ draft, names }: StoredHiddenNote, board: DocumentView): boolean {
  if (draft.content === null) return false;
  const written = plainText(draft.content);
  const candidates = names === 'anonymous' ? board.ids() : [draft.id];
  for (const id of candidates) {
    const object = board.get(id);
    const content = object?.kind === 'note' ? object.texts.text?.content : undefined;
    if (content !== undefined && plainText(content) === written) return true;
  }
  return false;
}
