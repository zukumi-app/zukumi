import type { BoardDetails } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { createBoard } from '~/api/routes';
import { dismissNotice, showNotice } from '~/notice/notices';
import { useNewBoard } from './use-new-board';
import { boardDetailsOf } from '../session/test-support';

vi.mock('~/api/routes');
vi.mock('~/notice/notices');

const navigateTo = vi.fn<(path: string) => Promise<void>>(() => Promise.resolve());
const locale = { value: 'de' };
const created = boardDetailsOf({ id: 'new' });

beforeEach(() => {
  vi.resetAllMocks();
  locale.value = 'de';
  vi.mocked(createBoard).mockResolvedValue(created);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useI18n', () => ({ locale }));
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  vi.stubGlobal('navigateTo', navigateTo);
  return () => {
    vi.unstubAllGlobals();
  };
});

const keys = () => vi.mocked(createBoard).mock.calls.map(([, key]) => key);

it('BRD-02 AK1: with a new board should name it in the language of the person and open it', async () => {
  await useNewBoard().create();

  expect(createBoard).toHaveBeenCalledExactlyOnceWith(
    { name: 'board.untitled', language: 'de' },
    expect.any(String),
  );
  expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/boards/new');
});

it('BRD-02 AK2: with a project open should create the board there', async () => {
  const place = { type: 'team', team: 'club', project: 'spring' } as const;

  await useNewBoard().create(place);

  expect(createBoard).toHaveBeenCalledExactlyOnceWith(
    { name: 'board.untitled', language: 'de', place },
    expect.any(String),
  );
});

it('SPR-03: with a language no board can have should create it in English', async () => {
  locale.value = 'nl';

  await useNewBoard().create();

  expect(createBoard).toHaveBeenCalledExactlyOnceWith(
    { name: 'board.untitled', language: 'en' },
    expect.any(String),
  );
});

it('BRD-02 AK1: with a second click while the board is being created should create only one', async () => {
  let finish: (board: BoardDetails) => void = () => undefined;
  vi.mocked(createBoard).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { create, isCreating } = useNewBoard();
  const first = create();

  await create();

  expect(isCreating.value).toBe(true);
  expect(createBoard).toHaveBeenCalledOnce();
  finish(created);
  await first;
  expect(isCreating.value).toBe(false);
});

it('BRD-02 AK1: with a server that takes long should say so until the board is there', async () => {
  vi.useFakeTimers();
  vi.mocked(showNotice).mockReturnValue(7);
  const answer = Promise.withResolvers<BoardDetails>();
  vi.mocked(createBoard).mockReturnValue(answer.promise);
  const creating = useNewBoard().create();
  await vi.advanceTimersByTimeAsync(100);
  const early = vi.mocked(showNotice).mock.calls.length;

  await vi.advanceTimersByTimeAsync(300);

  expect(early).toBe(0);
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'overview.creating', stays: true });
  expect(dismissNotice).not.toHaveBeenCalled();
  answer.resolve(created);
  await creating;
  expect(dismissNotice).toHaveBeenCalledExactlyOnceWith(7);
  vi.useRealTimers();
});

it('BRD-02 AK1: with a failure should say why, stay and allow another attempt', async () => {
  vi.mocked(createBoard).mockRejectedValue(new Error('offline'));
  const { create, isCreating } = useNewBoard();

  await create();

  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'problem' });
  expect(navigateTo).not.toHaveBeenCalled();
  expect(isCreating.value).toBe(false);
});

it('BRD-02 AK1: with another attempt after a lost answer should ask for the same board', async () => {
  vi.mocked(createBoard).mockRejectedValueOnce(new Error('offline'));
  const { create } = useNewBoard();
  await create();

  await create();

  const [first, second] = keys();
  expect(second).toBe(first);
});

it('BRD-02 AK2: with a lost answer and another place chosen should ask for another board', async () => {
  vi.mocked(createBoard).mockRejectedValueOnce(new Error('offline'));
  vi.mocked(createBoard).mockRejectedValueOnce(new Error('offline'));
  const spring = { type: 'team', team: 'club', project: 'spring' } as const;
  const { create } = useNewBoard();
  await create(spring);
  await create({ ...spring, project: 'autumn' });

  await create(spring);

  const [first, elsewhere, again] = keys();
  expect(elsewhere).not.toBe(first);
  expect(again).toBe(first);
});

it('BRD-02 AK1: with a board created before should ask for another one', async () => {
  const { create } = useNewBoard();
  await create();

  await create();

  const [first, second] = keys();
  expect(second).not.toBe(first);
});
