import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestFile } from '../api/request';
import { forgetMemory } from '../session/tab-memory';
import { isPictureKnown, personPicture } from './person-pictures';

vi.mock('../api/request', () => ({ requestFile: vi.fn<typeof requestFile>() }));

const picture = new Blob(['picture']);
const revokeObjectURL = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:mira', revokeObjectURL });
});

afterEach(() => {
  forgetMemory();
  vi.unstubAllGlobals();
});

it('ZUG-01: with a person in several places should load the picture once', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);

  const [first, second] = [personPicture('mira', 'one'), personPicture('mira', 'one')];

  await vi.waitFor(() => {
    expect([first.value, second.value]).toEqual(['blob:mira', 'blob:mira']);
  });
  expect(requestFile).toHaveBeenCalledOnce();
});

it('ZUG-01: with a picture asked for should know it until somebody signs out', () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const before = isPictureKnown('mira', 'one');
  personPicture('mira', 'one');
  const after = isPictureKnown('mira', 'one');

  forgetMemory();

  expect([before, after, isPictureKnown('mira', 'one')]).toEqual([false, true, false]);
});

it('ZUG-01: with a picture that does not load should keep the figure and ask again later', async () => {
  vi.mocked(requestFile).mockRejectedValueOnce(new Error('gone')).mockResolvedValue(picture);
  const first = personPicture('mira', 'one');
  await vi.waitFor(() => {
    expect(personPicture('mira', 'one').value).toBe('blob:mira');
  });

  expect(first.value).toBeNull();
});

it('ZUG-01: with somebody signing out should keep no picture of anybody', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const before = personPicture('mira', 'one');
  await vi.waitFor(() => {
    expect(before.value).toBe('blob:mira');
  });

  forgetMemory();
  personPicture('mira', 'one');

  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:mira');
  expect(requestFile).toHaveBeenCalledTimes(2);
});

it('ZUG-01: with a picture that arrives after signing out should show it to nobody', async () => {
  const arriving = Promise.withResolvers<Blob>();
  vi.mocked(requestFile).mockReturnValue(arriving.promise);
  const shown = personPicture('mira', 'one');

  forgetMemory();
  arriving.resolve(picture);
  await arriving.promise;
  await Promise.resolve();

  expect(shown.value).toBeNull();
});
