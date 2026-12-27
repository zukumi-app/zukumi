import type { SearchResults } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { searchEverywhere } from './routes';
import { useSearch } from './use-search';

vi.mock('./routes');

function page(names: string[], next: string | null = null): SearchResults {
  const boards = names.map((name) => ({ board: { name }, hits: [] }));
  return { boards, teams: [], projects: [], next } as unknown as SearchResults;
}

const namesIn = (results: SearchResults | null) => results?.boards.map(({ board }) => board.name);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

it('SVE-02 AK1: with quick typing should search once for the last text', async () => {
  vi.mocked(searchEverywhere).mockResolvedValue(page(['Ideas']));
  const search = useSearch();
  search.type('i');
  search.type('idea');

  await vi.runAllTimersAsync();

  expect(searchEverywhere).toHaveBeenCalledExactlyOnceWith('idea', null);
  expect(namesIn(search.results.value)).toEqual(['Ideas']);
});

it('SVE-02 AK1: with a late answer to a former search should keep the newer results', async () => {
  const late = Promise.withResolvers<SearchResults>();
  vi.mocked(searchEverywhere)
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(page(['New']));
  const search = useSearch();
  const former = search.search('old');
  await search.search('new');

  late.resolve(page(['Old']));
  await former;

  expect(namesIn(search.results.value)).toEqual(['New']);
  expect(search.searched.value).toBe('new');
});

it('SVE-02 AK1: with more results requested should add them to the first ones', async () => {
  vi.mocked(searchEverywhere)
    .mockResolvedValueOnce(page(['First'], 'second'))
    .mockResolvedValueOnce(page(['Second']));
  const search = useSearch();
  await search.search('idea');

  await search.loadMore();

  expect(searchEverywhere).toHaveBeenLastCalledWith('idea', 'second');
  expect(namesIn(search.results.value)).toEqual(['First', 'Second']);
});

it('with an empty field should show no results and ask nobody', async () => {
  const search = useSearch();

  await search.search('  ');

  expect(searchEverywhere).not.toHaveBeenCalled();
  expect(search.results.value).toBeNull();
});

it('with a failure should keep its reason and the former results', async () => {
  const error = new ApiError('rate_limited');
  vi.mocked(searchEverywhere)
    .mockResolvedValueOnce(page(['Ideas']))
    .mockRejectedValueOnce(error);
  const search = useSearch();
  await search.search('idea');

  await search.search('ideas');

  expect(search.problem.value).toBe(error);
  expect(namesIn(search.results.value)).toEqual(['Ideas']);
});
