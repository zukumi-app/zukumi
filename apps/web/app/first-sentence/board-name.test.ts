import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '~/api/request';
import { changeBoard, findBoard } from '~/api/routes';
import { boardDetailsOf } from '../session/test-support';
import { followName, nameFrom } from './board-name';

vi.mock('~/api/routes');

const board = { id: 'board', name: 'Untitled board' };
const found = (name: string, version = 3) => ({
  ...boardDetailsOf({ id: board.id, name, version }),
  needsReason: false as const,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.mocked(findBoard).mockResolvedValue(found(board.name));
  vi.mocked(changeBoard).mockImplementation((_id, { name = '' }) => Promise.resolve(found(name)));
  return () => {
    vi.useRealTimers();
  };
});

/** Somebody writes in the first note of the board. */
function write(text: string) {
  const now = { text, isWriting: true };
  const keep = vi.fn<(line: string) => void>();
  const done = vi.fn<() => void>();
  const note = { id: 'note', text: () => now.text, isWriting: () => now.isWriting };
  followName({ board, note, keep, done });
  return { now, keep, done };
}

const names = () => vi.mocked(changeBoard).mock.calls.map(([, { name }]) => name);

it.each([
  ['Summer party\nWho brings what?', 'Summer party'],
  ['\n  \n Summer \t party ', 'Summer party'],
  ['', ''],
  ['夏祭り', '夏祭り'],
])('BRD-02: with %j written should take the first line with words', (text, expected) => {
  expect(nameFrom(text)).toBe(expected);
});

it('BRD-02: with a line too long for a name should cut it between two words', () => {
  const name = nameFrom('party '.repeat(40));

  expect(name.length).toBeLessThanOrEqual(120);
  expect(name).toMatch(/party…$/);
});

it('BRD-02: with a cut through an emoji should leave it out as a whole', () => {
  const name = nameFrom('🎉'.repeat(100));

  expect(name).toBe(`${'🎉'.repeat(59)}…`);
});

it('BRD-02: with a pause in the first line should name the board after it', async () => {
  write('Summer party');

  await vi.advanceTimersByTimeAsync(1_500);

  expect(changeBoard).toHaveBeenCalledExactlyOnceWith(board.id, { name: 'Summer party' }, 3);
});

it('BRD-02: with somebody still typing should wait for a pause', async () => {
  const { now } = write('S');
  await vi.advanceTimersByTimeAsync(800);
  now.text = 'Su';

  await vi.advanceTimersByTimeAsync(700);

  expect(changeBoard).not.toHaveBeenCalled();
});

it('BRD-02: with the line changed later should follow it', async () => {
  const { now } = write('Party');
  await vi.advanceTimersByTimeAsync(1_500);
  vi.mocked(findBoard).mockResolvedValue(found('Party', 4));
  now.text = 'Party in June';

  await vi.advanceTimersByTimeAsync(1_500);

  expect(names()).toEqual(['Party', 'Party in June']);
});

it('BRD-02: with a name somebody has given should keep that', async () => {
  vi.mocked(findBoard).mockResolvedValue(found('Our plans'));
  const { done } = write('Party');

  await vi.advanceTimersByTimeAsync(5_000);

  expect(changeBoard).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledOnce();
});

it('BRD-02: with the note left should name the board once more and stop', async () => {
  const { now, done } = write('Party');
  now.isWriting = false;
  await vi.advanceTimersByTimeAsync(5_000);
  now.text = 'Something else';

  await vi.advanceTimersByTimeAsync(5_000);

  expect(names()).toEqual(['Party']);
  expect(done).toHaveBeenCalledOnce();
});

it('BRD-02: with the connection gone should try again later', async () => {
  vi.mocked(findBoard).mockRejectedValueOnce(new ApiError('offline'));
  const { now } = write('Party');
  now.isWriting = false;

  await vi.advanceTimersByTimeAsync(10_000);

  expect(names()).toEqual(['Party']);
});
