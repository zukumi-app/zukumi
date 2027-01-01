import {
  emptyTextField,
  plainText,
  type Id,
  type RichText,
  type SentOperation,
} from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import type { HiddenChange, StoredHiddenNote } from './hidden-storage';
import { writableProps } from './changed-operation';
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
    const [late, send] = [vi.fn<(note: StoredHiddenNote) => void>(), vi.fn<() => void>()];
    const writing = new HiddenWriting({
      ...{ board: viewOf(saved), clock: { at: (time) => time }, late, send },
      ...{
        store: vi.fn<() => void>(),
        changed: vi.fn<() => void>(),
        placed: vi.fn<() => void>(),
        isWriting: () => false,
        unnamed: vi.fn<() => void>(),
      },
      ...{ refused: vi.fn<() => void>(), rejected: vi.fn<() => void>() },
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

it('WRK-04 AK8: with text going on hidden should be safe in the browser before the text format has loaded', () => {
  const note = boardObject('note', { x: 5, y: 6 });
  const store = vi.fn<(change: HiddenChange) => void>();
  const writing = new HiddenWriting({
    ...{
      board: viewOf(note),
      clock: { at: (time) => time },
      late: vi.fn<() => void>(),
      send: vi.fn<() => void>(),
    },
    ...{
      store,
      changed: vi.fn<() => void>(),
      placed: vi.fn<() => void>(),
      isWriting: () => false,
      unnamed: vi.fn<() => void>(),
    },
    ...{ refused: vi.fn<() => void>(), rejected: vi.fn<() => void>() },
    newId: (): Id => crypto.randomUUID(),
  });
  const round = openRound();
  writing.setRound(round);

  writing.continueText({ object: note.id, field: 'text', content: richText('Written') });

  const [kept] = store.mock.lastCall?.[0].put ?? [];
  expect(kept?.draft).toMatchObject({ round: round.id, place: { x: 5, y: 6 } });
  expect(plainText(kept?.draft.content ?? richText(''))).toBe('Written');
});

it('Q-05: with only hidden notes changed or open objects moved should not look at the whole board', () => {
  const board = { size: 0, get: vi.fn(), ids: vi.fn(() => []) };
  const ignore = (): void => undefined;
  const writing = new HiddenWriting({
    ...{ board, clock: { at: (time: number) => time }, late: ignore, send: ignore },
    ...{ store: ignore, changed: ignore, placed: ignore, unnamed: ignore },
    ...{ refused: ignore, rejected: ignore, isWriting: () => false },
    newId: (): Id => crypto.randomUUID(),
  });
  writing.setRound(openRound());
  const props = writableProps(boardObject('note').props);
  const object = crypto.randomUUID();
  writing.take([{ op: 'create', object, kind: 'note', props }], []);
  board.ids.mockClear();

  writing.take([{ op: 'set', object, props: { x: 5 } }], []);
  const move: SentOperation = { op: 'set', object: crypto.randomUUID(), props: { x: 5 } };
  const { open } = writing.take([move], []);

  expect(open).toEqual([move]);
  expect(board.ids).not.toHaveBeenCalled();
});
