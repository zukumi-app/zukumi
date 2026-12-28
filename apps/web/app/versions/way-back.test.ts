import { expect, it, vi } from 'vitest';
import { wayBack } from './way-back';

const [before, restored] = ['before', 'restored'];

it('SVE-03 AK3: with a restored version taken back and repeated should build on what it has left', async () => {
  const restore = vi.fn().mockResolvedValueOnce(13).mockResolvedValueOnce(14);
  const step = wayBack({ before, restored, seq: 12 }, restore);

  step.undo();
  await vi.waitFor(() => {
    expect(restore).toHaveResolvedTimes(1);
  });
  step.redo();

  expect(restore.mock.calls).toEqual([
    [before, 12],
    [restored, 13],
  ]);
});

it('SVE-03 AK3: with the way back refused should not take newer changes for its own', async () => {
  const restore = vi.fn().mockResolvedValue(null);
  const step = wayBack({ before, restored, seq: 12 }, restore);

  step.undo();
  await vi.waitFor(() => {
    expect(restore).toHaveResolvedTimes(1);
  });
  step.undo();

  expect(restore).toHaveBeenLastCalledWith(before, 12);
});
