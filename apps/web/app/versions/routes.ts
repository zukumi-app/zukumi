import {
  boardEventPageSchema,
  boardVersionSchema,
  deletedPageSchema,
  restoredVersionSchema,
  versionContentsSchema,
  versionPageSchema,
  type BoardEvent,
  type BoardVersion,
  type DeletedPage,
  type Id,
  type Page,
  type Seq,
  type VersionContents,
} from '@zukumi/model';
import { command, request } from '../api/request';
import { whenAllSaved } from '../connection/saved-objects';

const root = (board: Id) => `/api/boards/${board}`;

function withCursor(path: string, cursor: string | null): string {
  return cursor === null ? path : `${path}?${new URLSearchParams({ cursor }).toString()}`;
}

/** Newest first. */
export function loadVersions(board: Id, cursor: string | null): Promise<Page<BoardVersion>> {
  return request(versionPageSchema, withCursor(`${root(board)}/versions`, cursor));
}

/** Without what is hidden right now. */
export function loadVersion(board: Id, version: Id): Promise<VersionContents> {
  return request(versionContentsSchema, `${root(board)}/versions/${version}`);
}

/** Keeps the board as it is now. Without a name only for some time. */
export async function saveVersion(board: Id, name: string | null): Promise<BoardVersion> {
  await whenAllSaved();
  return request(boardVersionSchema, `${root(board)}/versions`, { method: 'POST', body: { name } });
}

/** A version with a name stays for good. */
export function nameVersion(board: Id, version: Id, name: string): Promise<BoardVersion> {
  const options = { method: 'PATCH', body: { name } } as const;
  return request(boardVersionSchema, `${root(board)}/versions/${version}`, options);
}

export function removeVersion(board: Id, version: Id): Promise<void> {
  return command(`${root(board)}/versions/${version}`, { method: 'DELETE' });
}

/** Answers with the version to go back to, `null` if the board was the same already. */
export async function restoreVersion(board: Id, version: Id): Promise<Id | null> {
  await whenAllSaved();
  const path = `${root(board)}/versions/${version}/restore`;
  return (await request(restoredVersionSchema, path, { method: 'POST' })).before;
}

/** Newest first, what has happened to the board as a whole. */
export function loadEvents(board: Id, cursor: string | null): Promise<Page<BoardEvent>> {
  return request(boardEventPageSchema, withCursor(`${root(board)}/events`, cursor));
}

/** Newest first, whatever was deleted together. */
export function loadDeleted(board: Id, cursor: string | null): Promise<DeletedPage> {
  return request(deletedPageSchema, withCursor(`${root(board)}/deleted`, cursor));
}

/** For good, also from versions. */
export function eraseDeleted(board: Id, steps: readonly Seq[]): Promise<void> {
  return command(`${root(board)}/deleted/erase`, { method: 'POST', body: { steps } });
}
