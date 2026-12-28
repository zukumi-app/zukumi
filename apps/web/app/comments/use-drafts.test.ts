import { beforeEach, expect, it } from 'vitest';
import { bodyOf } from './comment-draft';
import type { DraftStorage, KeptDrafts } from './draft-storage';
import { comment, thread } from './test-support';
import { newKey, useDrafts } from './use-drafts';

let kept: KeptDrafts;
const storage: DraftStorage = {
  read: () => kept,
  write: (drafts) => {
    kept = drafts;
  },
};
beforeEach(() => {
  kept = new Map();
});

const written = (text: string) => ({ text, mentions: [] });
const threads = new Map([['thread', thread({ comments: [comment({ id: 'one' })] })]]);

it('with thread and comment still there should leave the texts where they are', () => {
  const drafts = useDrafts(storage);
  drafts.keep('thread', written('A reply'));
  drafts.keep('one', written('Changed words'));

  const isRescued = drafts.rescue(threads);

  expect(isRescued).toBe(false);
  expect([...drafts.all.value.keys()]).toEqual(['thread', 'one']);
});

it('ZUS-07 AK3: with the thread deleted should move the reply into the next new comment', () => {
  const drafts = useDrafts(storage);
  drafts.keep('thread', written('A reply'));

  const isRescued = drafts.rescue(new Map());

  expect(isRescued).toBe(true);
  expect([...drafts.all.value]).toEqual([[newKey, written('A reply')]]);
});

it('with only the comment deleted that somebody is changing should rescue the change', () => {
  const drafts = useDrafts(storage);
  drafts.keep('one', written('Changed words'));
  const left = thread({ comments: [comment({ id: 'one', body: null }), comment({ id: 'two' })] });

  drafts.rescue(new Map([['thread', left]]));

  expect(drafts.all.value.get(newKey)?.text).toBe('Changed words');
});

it('with a new comment begun already should keep both texts and their mentions', () => {
  const drafts = useDrafts(storage);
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
  const drafts = useDrafts(storage);
  drafts.keep('thread', written('  '));

  expect(drafts.rescue(new Map())).toBe(false);
});

it('ZUS-07 AK1: with a text kept from before the reload should go on with it', () => {
  useDrafts(storage).keep('thread', written('Half a reply'));

  const afterwards = useDrafts(storage);

  expect(afterwards.all.value.get('thread')).toEqual(written('Half a reply'));
});

it('ZUS-07 AK1: with the text sent should not keep it any longer', () => {
  const drafts = useDrafts(storage);
  drafts.keep('thread', written('Half a reply'));

  drafts.keep('thread', null);

  expect(kept.size).toBe(0);
});
