import type { Id } from '@zukumi/model';
import {
  ownVotesSchema,
  voteInfoSchema,
  type OwnVotes,
  type VoteChoice,
  type VoteInfo,
  type VoteStart,
} from '@zukumi/model/service';
import { z } from 'zod';
import { request } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

const pathOf = (board: Id) => `/api/boards/${board}/votes`;
const votePageSchema = z.object({ items: z.array(voteInfoSchema), next: z.string().nullable() });

/** The latest ones, newest first. */
export async function loadVotes(board: Id): Promise<VoteInfo[]> {
  return (await request(votePageSchema, pathOf(board))).items;
}

export async function startVote(board: Id, body: VoteStart): Promise<VoteInfo> {
  if (body.frame !== null) await whenSaved(body.frame, 'fails');
  return request(voteInfoSchema, pathOf(board), { method: 'POST', body });
}

export function closeVote(board: Id, vote: Id): Promise<VoteInfo> {
  return request(voteInfoSchema, `${pathOf(board)}/${vote}/close`, { method: 'POST' });
}

export function loadOwnVotes(board: Id, vote: Id): Promise<OwnVotes> {
  return request(ownVotesSchema, `${pathOf(board)}/${vote}/own`);
}

/** Names the new number and the one before, so that neither a repeated nor an outdated request counts. */
export async function giveVotes(
  board: Id,
  vote: Id,
  object: Id,
  choice: VoteChoice,
): Promise<OwnVotes> {
  await whenSaved(object, 'waits');
  const path = `${pathOf(board)}/${vote}/choices/${object}`;
  return request(ownVotesSchema, path, { method: 'PUT', body: choice });
}

export function reportDone(board: Id, vote: Id, isDone: boolean): Promise<OwnVotes> {
  const method = isDone ? 'PUT' : 'DELETE';
  return request(ownVotesSchema, `${pathOf(board)}/${vote}/done`, { method });
}
