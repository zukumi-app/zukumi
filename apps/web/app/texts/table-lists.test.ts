import { recordOf } from '@zukumi/model';
import { laterAreas, type LaterArea } from '~~/i18n/areas';
import { expect, it, vi, type Mock } from 'vitest';
import type { Table } from './loaded-areas';
import { TableLists, type TableList } from './table-lists';

function listOf(language: string): TableList {
  const tableOf = (area: LaterArea) => (): Promise<{ default: Table }> =>
    Promise.resolve({ default: { [area]: language } });
  return recordOf(laterAreas, tableOf);
}

interface Setup {
  readonly german: Mock<() => Promise<TableList>>;
  readonly english: Mock<() => Promise<TableList>>;
  readonly lists: TableLists;
}

function setUp(): Setup {
  const german = vi.fn(() => Promise.resolve(listOf('de')));
  const english = vi.fn(() => Promise.resolve(listOf('en')));
  const lists = new Map([
    ['de', german],
    ['en', english],
  ]);
  return { german, english, lists: new TableLists(lists) };
}

it('SPR-02 AK5: with a table of one language should ask for the list of no other', async () => {
  const { lists, english } = setUp();

  expect(await lists.fetch('de', 'board')).toEqual({ board: 'de' });
  expect(english).not.toHaveBeenCalled();
});

it('SPR-01: with a language nobody offers should say so', async () => {
  await expect(setUp().lists.fetch('nl', 'board')).rejects.toThrow('no tables in "nl"');
});

it('SPR-01: with the list lost while the page waited for something else should ask once more', async () => {
  const { lists, german } = setUp();
  german.mockRejectedValueOnce(new Error('offline'));

  lists.ahead('de');

  expect(await lists.fetch('de', 'sharing')).toEqual({ sharing: 'de' });
  expect(german).toHaveBeenCalledTimes(2);
});
