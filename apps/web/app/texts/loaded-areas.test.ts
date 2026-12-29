import { expect, it, vi } from 'vitest';
import { LoadedAreas } from './loaded-areas';

function setUp() {
  const fetch = vi.fn((language: string, area: string) => Promise.resolve({ [area]: language }));
  const add = vi.fn<() => void>();
  return { fetch, add, areas: new LoadedAreas({ fetch, add }) };
}

it('SPR-02 AK5: with an area needed should load only the table of the active language', async () => {
  const { areas, fetch, add } = setUp();

  await areas.need(['board'], 'de');

  expect(fetch.mock.calls).toEqual([['de', 'board']]);
  expect(add).toHaveBeenCalledExactlyOnceWith('de', { board: 'de' });
});

it('with an area needed twice should load it once', async () => {
  const { areas, fetch } = setUp();

  await Promise.all([areas.need(['board'], 'de'), areas.need(['board', 'sharing'], 'de')]);

  expect(fetch.mock.calls).toEqual([
    ['de', 'board'],
    ['de', 'sharing'],
  ]);
});

it('SPR-02 AK3: with another language should bring along every area in use', async () => {
  const { areas, add } = setUp();
  await areas.need(['board', 'sharing'], 'de');
  add.mockClear();

  await areas.prepare('en');

  expect(add.mock.calls).toEqual([
    ['en', { board: 'en' }],
    ['en', { sharing: 'en' }],
  ]);
});

it('with a table that could not be loaded should try again the next time', async () => {
  const { areas, fetch, add } = setUp();
  fetch.mockRejectedValueOnce(new Error('offline'));
  await expect(areas.need(['board'], 'de')).rejects.toThrow('offline');

  await areas.need(['board'], 'de');

  expect(add).toHaveBeenCalledOnce();
});

it('SPR-02 AK5: with an area needed while another language loads should bring that one along too', async () => {
  const { areas, fetch, add } = setUp();
  await areas.need(['board'], 'de');
  const english = Promise.withResolvers<{ board: string }>();
  fetch.mockReturnValueOnce(english.promise);
  const prepared = areas.prepare('en');

  await areas.need(['comments'], 'de');
  english.resolve({ board: 'en' });
  await prepared;

  expect(add.mock.calls).toContainEqual(['en', { comments: 'en' }]);
});
