import { expect, it, vi } from 'vitest';
import type { Page } from '@zukumi/model/service';
import { ApiError } from '../api/request';
import { usePages } from './use-pages';

const load = vi.fn<(cursor: string | null) => Promise<Page<string>>>();

const listOf = (...pages: Page<string>[]) => {
  load.mockReset();
  for (const page of pages) load.mockResolvedValueOnce(page);
  return usePages(load, (item) => item);
};

it('with a second page should add it and repeat nothing', async () => {
  const list = listOf({ items: ['c', 'b'], next: 'cursor' }, { items: ['b', 'a'], next: null });
  await list.reload();

  await list.loadMore();

  expect(load).toHaveBeenLastCalledWith('cursor');
  expect(list.items.value).toEqual(['c', 'b', 'a']);
  expect(list.hasMore.value).toBe(false);
});

it('with something new should begin again at the top', async () => {
  const list = listOf({ items: ['b'], next: null }, { items: ['c', 'b'], next: null });
  await list.reload();

  await list.reload();

  expect(list.items.value).toEqual(['c', 'b']);
});

it('with more wanted while it begins again should not lose what is new', async () => {
  const list = listOf({ items: ['b'], next: 'cursor' });
  await list.reload();
  const fresh = Promise.withResolvers<Page<string>>();
  load.mockReturnValueOnce(fresh.promise).mockResolvedValueOnce({ items: ['a'], next: null });

  const reloading = list.reload();
  await list.loadMore();
  fresh.resolve({ items: ['c', 'b'], next: 'cursor' });
  await reloading;

  expect(list.items.value).toEqual(['c', 'b']);
  await list.loadMore();
  expect(list.items.value).toEqual(['c', 'b', 'a']);
});

it('with a page that does not arrive should keep the list and tell why', async () => {
  const list = listOf({ items: ['b'], next: 'cursor' });
  await list.reload();
  const failure = new ApiError('offline');
  load.mockRejectedValueOnce(failure);

  await list.loadMore();

  expect(list.items.value).toEqual(['b']);
  expect(list.hasMore.value).toBe(true);
  expect(list.problem.value).toBe(failure);
});

it('with something added on this page should show it without asking the server', async () => {
  const list = listOf({ items: ['b'], next: 'cursor' });
  await list.reload();

  list.change((items) => ['c', ...items]);

  expect(list.items.value).toEqual(['c', 'b']);
  expect(load).toHaveBeenCalledOnce();
});

it('with something added before the first page is there should show it alone', () => {
  const list = listOf();

  list.change((items) => ['c', ...items]);

  expect(list.items.value).toEqual(['c']);
});
