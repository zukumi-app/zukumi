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
  type BoardPatch,
  type BoardSummary,
  type DemoPerson,
  type DemoSignIn,
  type FoundBoard,
  type Id,
  type Me,
  type ObjectInfo,
  type Page,
  type PeopleOnBoard,
  type PersonRef,
  type Preferences,
  type PreferencesPatch,
  type VisitedView,
} from '@zukumi/model';
import { ApiError, command, request, requestFile } from './request';

export async function loadDemoPersons(): Promise<DemoPerson[]> {
  return (await request(demoPersonsSchema, '/auth/demo')).persons;
}

/** Signs in and names the page to continue with. */
export async function signInAs(body: DemoSignIn): Promise<string> {
  const { redirectTo } = await request(signedInSchema, '/auth/demo', { method: 'POST', body });
  forgetPictures();
  return redirectTo;
}

export async function signOut(everywhere: boolean): Promise<void> {
  await command(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
  forgetPictures();
}

/**
 * Makes the browser forget the pictures it has kept, for whoever uses it next. With a large cache that
 * takes seconds, so nobody waits for it, and it goes on while the page changes.
 */
export function forgetPictures(): void {
  // An own signal lifts the usual time limit, which clearing a large cache can exceed.
  const { signal } = new AbortController();
  command('/auth/forget-pictures', { method: 'POST', outlivesPage: true, signal }).catch(() => {
    // Nobody can see them without the right, and the next sign-in here tries again.
  });
}

export function loadMe(): Promise<Me> {
  return request(meSchema, '/api/me');
}

export function savePreferences(body: PreferencesPatch): Promise<Preferences> {
  return request(preferencesReplySchema, '/api/me/preferences', { method: 'PATCH', body });
}

/** Collecting everything about a person takes longer than other requests. */
const longestExportMs = 60_000;

export function loadOwnData(): Promise<Blob> {
  return requestFile('/api/me/data', AbortSignal.timeout(longestExportMs));
}

export function loadPersons(): Promise<PersonRef[]> {
  return collect((cursor) => request(personPageSchema, withCursor('/api/accounts', cursor)));
}

/** All boards of the person, or those of one team. */
export function loadBoards(
  onPage?: (boards: BoardSummary[]) => void,
  team: Id | null = null,
): Promise<BoardSummary[]> {
  const path =
    team === null ? '/api/boards' : `/api/boards?${new URLSearchParams({ team }).toString()}`;
  return collect((cursor) => request(boardPageSchema, withCursor(path, cursor)), onPage);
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
