import { z } from 'zod';
import { idSchema } from './base.ts';
import { limits } from './limits.ts';
import { voteRulesSchema } from './vote.ts';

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
  /** The number the person saw. If another one counts by now, nothing changes. */
  before: z.int().min(0).max(limits.votesPerPerson).optional(),
});

export type VoteChoice = z.infer<typeof voteChoiceSchema>;
