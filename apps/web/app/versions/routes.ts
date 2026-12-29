import { tolerant, type Id, type Seq, type Unreadable } from '@zukumi/model';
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
  type DeletedStep,
  type Page,
  type RestoredVersion,
  type VersionContents,
} from '@zukumi/model/service';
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
export function loadVersion(board: Id, version: Id): Promise<VersionContents & Unreadable> {
  return request(tolerant(versionContentsSchema), `${root(board)}/versions/${version}`);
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

/** With a number the server refuses if anybody has changed the board after it. */
export async function restoreVersion(
  board: Id,
  version: Id,
  ifUnchangedSince?: Seq,
): Promise<RestoredVersion> {
  await whenAllSaved();
  const path = `${root(board)}/versions/${version}/restore`;
  const body = ifUnchangedSince === undefined ? {} : { ifUnchangedSince };
  return request(restoredVersionSchema, path, { method: 'POST', body });
}

/** Newest first, what has happened to the board as a whole. */
export function loadEvents(board: Id, cursor: string | null): Promise<Page<BoardEvent>> {
  return request(boardEventPageSchema, withCursor(`${root(board)}/events`, cursor));
}

/** Newest first, whatever was deleted together. */
export function loadDeleted(board: Id, cursor: string | null): Promise<DeletedPage> {
  return request(deletedPageSchema, withCursor(`${root(board)}/deleted`, cursor));
}

/** For good, also from versions. The server refuses if the step has other objects by now. */
export function eraseDeleted(board: Id, { seq, fingerprint }: DeletedStep): Promise<void> {
  const body = { steps: [seq], ...(fingerprint !== undefined && { fingerprints: [fingerprint] }) };
  return command(`${root(board)}/deleted/erase`, { method: 'POST', body });
}
