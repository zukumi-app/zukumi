import { effectScope } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { bodyOf } from './comment-draft';
import type { DraftStorage, KeptDrafts } from './draft-storage';
import { comment, thread } from './test-support';
import { newKey, useDrafts } from './use-drafts';

let kept: KeptDrafts | null;
const storage: DraftStorage = {
  read: () => kept ?? new Map<string, never>(),
  isThere: () => kept !== null,
  write: (drafts) => {
    if (isFull) return false;
    kept = drafts;
    return true;
  },
};
let isFull: boolean;
const notKept = vi.fn<() => void>();
beforeEach(() => {
  kept = null;
  isFull = false;
  notKept.mockReset();
});

const written = (text: string) => ({ text, mentions: [] });
const threads = new Map([['thread', thread({ comments: [comment({ id: 'one' })] })]]);

it('with thread and comment still there should leave the texts where they are', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('A reply'));
  drafts.keep('one', written('Changed words'));

  const isRescued = drafts.rescue(threads);

  expect(isRescued).toBe(false);
  expect([...drafts.all.value.keys()]).toEqual(['thread', 'one']);
});

it('ZUS-07 AK3: with the thread deleted should move the reply into the next new comment', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('A reply'));

  const isRescued = drafts.rescue(new Map());

  expect(isRescued).toBe(true);
  expect([...drafts.all.value]).toEqual([[newKey, written('A reply')]]);
});

it('with only the comment deleted that somebody is changing should rescue the change', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('one', written('Changed words'));
  const left = thread({ comments: [comment({ id: 'one', body: null }), comment({ id: 'two' })] });

  drafts.rescue(new Map([['thread', left]]));

  expect(drafts.all.value.get(newKey)?.text).toBe('Changed words');
});

it('with a new comment begun already should keep both texts and their mentions', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep(newKey, written('First'));
  drafts.keep('thread', { text: 'Ask @Mira', mentions: [{ start: 4, end: 9, person: 'mira' }] });

  drafts.rescue(new Map());

  const draft = drafts.all.value.get(newKey);
  expect(draft?.text).toBe('First\n\nAsk @Mira');
  expect(draft === undefined ? undefined : bodyOf(draft)).toContainEqual({
    type: 'mention',
    person: 'mira',
  });
});

it('with nothing but spaces should not speak of a rescue', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('  '));

  expect(drafts.rescue(new Map())).toBe(false);
});

it('ZUS-07 AK1: with a text kept from before the reload should go on with it', () => {
  useDrafts(storage, notKept).keep('thread', written('Half a reply'));

  const afterwards = useDrafts(storage, notKept);

  expect(afterwards.all.value.get('thread')).toEqual(written('Half a reply'));
});

it('ZUS-07 AK1: with the text sent should not keep it any longer', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Half a reply'));

  drafts.keep('thread', null);

  expect(kept).toEqual(new Map());
});

/** The drafts of a board that has been closed again. */
function closedDrafts(...texts: readonly (readonly [string, string])[]) {
  const scope = effectScope();
  const drafts = scope.run(() => useDrafts(storage, notKept));
  if (drafts === undefined) throw new Error('The scope has ended');
  for (const [key, text] of texts) drafts.keep(key, written(text));
  scope.stop();
  return drafts;
}

it('ZUS-07 AK1: with an answer after the board was opened anew should keep what was written there', () => {
  const left = closedDrafts(['thread', 'Sent']);
  useDrafts(storage, notKept).keep('other', written('Written later'));

  left.settle('thread', written('Sent'), 'thread');

  expect(kept).toEqual(new Map([['other', written('Written later')]]));
});

it('ZUS-07 AK1: with the answer emptying the storage after the board was opened anew should go on keeping what is written there', () => {
  const left = closedDrafts(['thread', 'Sent']);
  const drafts = useDrafts(storage, notKept);
  left.settle('thread', written('Sent'), 'thread');

  drafts.keep('other', written('Written later'));

  expect(kept?.get('other')).toEqual(written('Written later'));
});

it('ZUG-03 AK1: with an answer after signing out should bring no text back', () => {
  const left = closedDrafts(['thread', 'Sent'], ['other', 'Half a reply']);
  kept = null;

  left.settle('thread', written('Sent'), 'thread');

  expect(kept).toBeNull();
});

it('ZUG-03 AK1: with the texts removed while the board is still open should store none again', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Sent'));
  drafts.keep('other', written('Half a reply'));
  kept = null;

  drafts.settle('thread', written('Sent'), 'thread');

  expect(kept).toBeNull();
});

it('ZUG-03 AK1: with the texts removed after all were sent should store none again', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Sent'));
  drafts.settle('thread', written('Sent'), 'thread');
  kept = null;

  drafts.keep('thread', written('Half a reply'));

  expect(kept).toBeNull();
});

it('with the same content after a reload should use the same ids, so that nothing is saved twice', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Yes'));
  const first = drafts.attempt('thread', 'Yes');

  const second = useDrafts(storage, notKept).attempt('thread', 'Yes');

  expect(second).toEqual(first);
});

it('with more typed and removed again should still use the same ids', () => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Yes'));
  const first = drafts.attempt('thread', 'Yes');
  drafts.keep('thread', written('Yes, but'));
  drafts.keep('thread', written('Yes'));

  expect(drafts.attempt('thread', 'Yes')).toEqual(first);
});

it.each([
  ['another text', written('No'), 'No'],
  ['the field emptied and the same words written anew', null, 'Yes'],
])('with %s should use new ids, so that the comment is saved', (_case, change, content) => {
  const drafts = useDrafts(storage, notKept);
  drafts.keep('thread', written('Yes'));
  const first = drafts.attempt('thread', 'Yes');
  drafts.keep('thread', change);
  drafts.keep('thread', written(content));

  expect(drafts.attempt('thread', content).comment).not.toBe(first.comment);
});

it('ZUS-07 AK1: with a full storage should say so once, and again only after it had worked', () => {
  const drafts = useDrafts(storage, notKept);
  isFull = true;
  drafts.keep('thread', written('A'));
  drafts.keep('thread', written('An'));
  const whileFull = notKept.mock.calls.length;
  isFull = false;
  drafts.keep('thread', written('And'));
  isFull = true;

  drafts.keep('thread', written('And so'));

  expect(whileFull).toBe(1);
  expect(notKept).toHaveBeenCalledTimes(2);
  expect(drafts.all.value.get('thread')?.text).toBe('And so');
});
