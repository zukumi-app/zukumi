import { emptyTextField, plainText, type Id, type RichText } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import type { StoredHiddenNote } from './hidden-storage';
import { HiddenWriting } from './hidden-writing';
import { openRound } from './test-support';

function richText(text: string): RichText {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

it.each(['shown', 'anonymous'] as const)(
  'WRK-04 AK8: with a round of names %s over while the text format is loading should ask instead of losing the text',
  async (names) => {
    const note = boardObject('note', { x: 5, y: 6 });
    const saved = {
      ...note,
      texts: { text: { ...emptyTextField(note.id), content: richText('Saved') } },
    };
    const [late, send] = [vi.fn<(note: StoredHiddenNote) => void>(), vi.fn()];
    const writing = new HiddenWriting({
      ...{ board: viewOf(saved), clock: { at: (time) => time }, late, send },
      ...{ store: vi.fn(), changed: vi.fn(), placed: vi.fn(), unnamed: vi.fn() },
      ...{ refused: vi.fn(), rejected: vi.fn() },
      newId: (): Id => crypto.randomUUID(),
    });
    const round = openRound({ names });
    writing.setRound(round);

    const isTaken = writing.continueText({
      ...{ object: note.id, field: 'text', content: richText('Saved and more') },
    });
    writing.setRound(null);

    await vi.waitFor(() => {
      expect(late).toHaveBeenCalledOnce();
    });
    const [kept] = late.mock.lastCall ?? [];
    expect(isTaken).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect(kept).toMatchObject({ names, draft: { round: round.id, place: { x: 5, y: 6 } } });
    expect(plainText(kept?.draft.content ?? richText(''))).toBe('and more');
  },
);
