import { z } from 'zod';
import { idSchema, lineSchema, type Id } from './base.ts';
import { limits } from './limits.ts';
import { type BoardObject } from './objects.ts';
import { timeBoxSchema } from './time-box.ts';

const votesSchema = z.int().min(1).max(limits.votesPerPerson);

/** What a vote is about. Neither how long it runs nor where it takes place. */
export const voteRulesSchema = z.strictObject({
  question: lineSchema(limits.voteQuestionCharacters).min(1),
  perPerson: votesSchema,
  perObject: votesSchema,
  guestsMayVote: z.boolean(),
});
export type VoteRules = z.infer<typeof voteRulesSchema>;

/** Only about objects that still exist, most votes first. */
const voteResultSchema = z.object({
  ranking: z.array(z.object({ object: idSchema, votes: z.int().min(1) })),
  voters: z.int().min(0),
});
export type VoteResult = z.infer<typeof voteResultSchema>;

export const voteInfoSchema = z.object({
  ...voteRulesSchema.shape,
  ...timeBoxSchema.shape,
  id: idSchema,
  /** `null`: the whole board. */
  frame: idSchema.nullable(),
  /** `null` until the vote is closed. */
  result: voteResultSchema.nullable(),
});
export type VoteInfo = z.infer<typeof voteInfoSchema>;

export const voteStartSchema = voteRulesSchema
  .extend({
    frame: idSchema.nullable(),
    durationMs: z.int().min(limits.shortestTimerMs).max(limits.longestTimerMs).nullable(),
    /** For votes that go on without a moderator, for some days at most. */
    endsAt: z.iso.datetime().nullable(),
  })
  .refine(({ durationMs, endsAt }) => durationMs === null || endsAt === null);
export type VoteStart = z.infer<typeof voteStartSchema>;

/** The new number of votes, so that a repeated request changes nothing. */
export const voteChoiceSchema = z.strictObject({
  votes: z.int().min(0).max(limits.votesPerPerson),
});
export type VoteChoice = z.infer<typeof voteChoiceSchema>;

/** Nobody but the person ever gets them. */
export const ownVotesSchema = z.object({
  vote: idSchema,
  choices: z.array(z.object({ object: idSchema, votes: votesSchema })),
  left: z.int().min(0),
  /** Has given all votes or said so. */
  isDone: z.boolean(),
});
export type OwnVotes = z.infer<typeof ownVotesSchema>;

export const voteServerMessages = [
  /** Out of everybody who may vote and is here or done. Never who, and not with every vote. */
  z.object({
    type: z.literal('vote_progress'),
    vote: idSchema,
    done: z.int().min(0),
    total: z.int().min(0),
  }),
] as const;

const votableKinds: ReadonlySet<string> = new Set(['note', 'card']);

/** Whether people can vote for the object. Without a frame, the vote is about the whole board. */
export function isVotable(
  objects: Pick<ReadonlyMap<Id, BoardObject>, 'get'>,
  id: Id,
  frame: Id | null,
): boolean {
  const object = objects.get(id);
  if (object === undefined || !votableKinds.has(object.kind)) return false;
  return frame === null || isInside(objects, object, frame);
}

function isInside(
  objects: Pick<ReadonlyMap<Id, BoardObject>, 'get'>,
  { props: { parent } }: BoardObject,
  frame: Id,
): boolean {
  if (parent === null || parent === frame) return parent === frame;
  const holder = objects.get(parent);
  return holder !== undefined && isInside(objects, holder, frame);
}
