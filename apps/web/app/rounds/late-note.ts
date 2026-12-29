import {
  isEmptyDraft,
  type DocumentView,
  type KeptText,
  type ObjectOf,
  type RichText,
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
  if (isSettled(note, board)) return { type: 'nothing' };
  // A change of a note right after somebody has come back would show who has written it.
  if (note.names !== 'shown') return { type: 'ask' };
  const revealed = board.get(note.draft.id);
  const isEmpty = isEmptyDraft(note.draft);
  if (revealed?.kind === 'note') return stepFor(revealed, isEmpty);
  if (isEmpty) return { type: 'nothing' };
  return note.wasSaved ? { type: 'keep', cause: 'deleted' } : { type: 'ask' };
}

/** Everything the person wrote is in view, or there was nothing. */
function isSettled(note: StoredHiddenNote, board: DocumentView): boolean {
  const { draft, wasSaved, addedAs } = note;
  // The answer to an earlier attempt to add it may have been lost.
  if (addedAs !== null && board.get(addedAs) !== undefined) return true;
  if (!isEmptyDraft(draft)) return isInView(note, board);
  return !wasSaved && board.get(draft.id) === undefined;
}

function stepFor(revealed: ObjectOf<'note'>, isEmpty: boolean): LateStep {
  if (Object.hasOwn(revealed.changedSeqs, 'text:text')) {
    return isEmpty ? { type: 'nothing' } : { type: 'keep', cause: 'changed' };
  }
  return isEmpty ? { type: 'delete' } : { type: 'replace', note: revealed };
}

/**
 * The answer of the server may have been lost although it had saved the version. Anonymous notes have
 * new ids, so only their text can tell.
 */
function isInView({ draft, names }: StoredHiddenNote, board: DocumentView): boolean {
  if (draft.content === null) return false;
  const written = runsOf(draft.content);
  const candidates = names === 'anonymous' ? board.ids() : [draft.id];
  for (const id of candidates) {
    const object = board.get(id);
    const content = object?.kind === 'note' ? object.texts['text']?.content : undefined;
    if (content !== undefined && runsOf(content) === written) return true;
  }
  return false;
}

/** Words with links, looks and check marks. How the characters are divided makes no difference. */
function runsOf({ content }: RichText): string {
  const paragraphs = content.map(({ attrs = null, direction = null, content: nodes = [] }) => {
    const runs: { text: string; look: string }[] = [];
    for (const { text, marks = [] } of nodes) {
      const look = JSON.stringify(marks);
      const last = runs.at(-1);
      if (last?.look === look) last.text += text;
      else runs.push({ text, look });
    }
    return [attrs !== null && [attrs.list, attrs.level, attrs.checked ?? null], direction, runs];
  });
  return JSON.stringify(paragraphs);
}
