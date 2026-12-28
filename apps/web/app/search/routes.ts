import { searchResultsSchema, type SearchResults } from '@zukumi/model/service';
import { request } from '../api/request';

export function searchEverywhere(text: string, cursor: string | null): Promise<SearchResults> {
  const query = new URLSearchParams({ text, ...(cursor !== null && { cursor }) });
  return request(searchResultsSchema, `/api/search?${query.toString()}`);
}
