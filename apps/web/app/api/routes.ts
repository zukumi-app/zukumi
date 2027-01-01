import type { Id } from '@zukumi/model';
import {
  boardDatesSchema,
  boardDetailsSchema,
  boardPageSchema,
  demoPersonsSchema,
  foundBoardSchema,
  meSchema,
  objectInfoSchema,
  peopleOnBoardSchema,
  personPageSchema,
  preferencesReplySchema,
  signedInSchema,
  type BoardCopy,
  type BoardCreate,
  type BoardDates,
  type BoardDetails,
  type BoardFilter,
  type BoardOrder,
  type BoardPatch,
  type BoardSummary,
  type DemoPerson,
  type DemoSignIn,
  type FoundBoard,
  type Me,
  type ObjectInfo,
  type Page,
  type PeopleOnBoard,
  type PersonRef,
  type Preferences,
  type PreferencesPatch,
  type VisitedView,
} from '@zukumi/model/service';
import { ApiError, command, request, requestFile } from './request';

export async function loadDemoPersons(): Promise<DemoPerson[]> {
  return (await request(demoPersonsSchema, '/auth/demo')).persons;
}

/** Signs in and names the page to continue with. */
export async function signInAs(body: DemoSignIn): Promise<string> {
  return (await request(signedInSchema, '/auth/demo', { method: 'POST', body })).redirectTo;
}

/** With a person named, the server refuses if somebody else has signed in meanwhile. */
export function signOut(everywhere: boolean, person?: Id): Promise<void> {
  return command(everywhere ? '/auth/logout-all' : '/auth/logout', {
    method: 'POST',
    ...(person !== undefined && { headers: { 'x-zukumi-person': person } }),
  });
}

export function loadMe(): Promise<Me> {
  return request(meSchema, '/api/me');
}

export function savePreferences(body: PreferencesPatch): Promise<Preferences> {
  return request(preferencesReplySchema, '/api/me/preferences', {
    method: 'PATCH',
    body,
    outlivesPage: true,
  });
}

/** Collecting everything about a person takes longer than other requests. */
const longestExportMs = 60_000;

export function loadOwnData(): Promise<Blob> {
  return requestFile('/api/me/data', AbortSignal.timeout(longestExportMs));
}

export function loadPersons(): Promise<PersonRef[]> {
  return collect((cursor) => request(personPageSchema, withCursor('/api/accounts', cursor)));
}

export interface WantedBoards {
  readonly team?: Id;
  readonly project?: Id;
  readonly show?: BoardFilter;
  readonly sort: BoardOrder;
  /** Part of the name, empty for all names. */
  readonly text?: string;
  /** Without who is on the boards, where nothing shows it. */
  readonly people?: 'none';
}

/** One page of the boards the person may see. */
export function loadBoards(
  { text = '', ...wanted }: WantedBoards,
  cursor: string | null,
): Promise<Page<BoardSummary>> {
  const query = new URLSearchParams({ ...wanted, ...(text !== '' && { text }) }).toString();
  return request(boardPageSchema, withCursor(`/api/boards?${query}`, cursor));
}

/** The key makes sure that a repeated request does not create a second board. */
export function createBoard(body: BoardCreate, key: Id): Promise<BoardDetails> {
  const headers = { 'idempotency-key': key };
  return request(boardDetailsSchema, '/api/boards', { method: 'POST', body, headers });
}

export function copyBoard(board: Id, body: BoardCopy, key: Id): Promise<BoardDetails> {
  const headers = { 'idempotency-key': key };
  return request(boardDetailsSchema, `/api/boards/${board}/copies`, {
    method: 'POST',
    body,
    headers,
  });
}

export function changeFavorite(board: Id, isFavorite: boolean): Promise<void> {
  return command(`/api/boards/${board}/favorite`, { method: isFavorite ? 'PUT' : 'DELETE' });
}

export function moveToTrash(board: Id): Promise<void> {
  return command(`/api/boards/${board}/trash`, { method: 'POST' });
}

export function restoreFromTrash(board: Id): Promise<void> {
  return command(`/api/boards/${board}/trash`, { method: 'DELETE' });
}

/** Before the administration gives a reason, there is little more than the name. */
export function findBoard(board: Id): Promise<FoundBoard> {
  return request(foundBoardSchema, `/api/boards/${board}`);
}

export function loadBoardDates(board: Id): Promise<BoardDates> {
  return request(boardDatesSchema, `/api/boards/${board}/dates`);
}

export async function loadBoard(board: Id): Promise<BoardDetails> {
  const found = await findBoard(board);
  if (found.needsReason) throw new ApiError('reason_needed');
  return found;
}

export function changeBoard(board: Id, body: BoardPatch, version: number): Promise<BoardDetails> {
  const headers = { 'if-match': `"${String(version)}"` };
  return request(boardDetailsSchema, `/api/boards/${board}`, {
    method: 'PATCH',
    body,
    headers,
    outlivesPage: true,
  });
}

/** Remembers where the person was, for the next visit and the overview. */
export function saveVisit(board: Id, view: VisitedView): Promise<void> {
  return command(`/api/boards/${board}/visit`, { method: 'PUT', body: { view } });
}

/** Everybody who can be named on the board, and who of them can be given a task. */
export function loadBoardPeople(board: Id): Promise<PeopleOnBoard> {
  return request(peopleOnBoardSchema, `/api/boards/${board}/people`);
}

/** Who has created an object and changed it last. Only asked for when somebody wants to know. */
export function loadObjectInfo(board: Id, object: Id): Promise<ObjectInfo> {
  return request(objectInfoSchema, `/api/boards/${board}/objects/${object}/info`);
}

export function withCursor(path: string, cursor: string | null): string {
  if (cursor === null) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}${new URLSearchParams({ cursor }).toString()}`;
}

/** Follows the pages of a list and reports what has arrived after each of them. */
export async function collect<T>(
  load: (cursor: string | null) => Promise<Page<T>>,
  onPage?: (items: T[]) => void,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<T> = await load(cursor);
    items.push(...page.items);
    cursor = page.next;
    onPage?.([...items]);
  } while (cursor !== null);
  return items;
}
