import { z } from 'zod';
import { idSchema, lineSchema } from './base.ts';

export const problemCodes = [
  'belongings_changed',
  'contents_hidden',
  'domain_not_allowed',
  'forbidden',
  'foreign_origin',
  'id_taken',
  'internal_error',
  'invalid_image',
  'invalid_request',
  'last_owner',
  'link_ended',
  'not_found',
  'no_votes_left',
  'nothing_running',
  'payload_too_large',
  'quota_exceeded',
  'rate_limited',
  'reason_needed',
  'round_over',
  'round_running',
  'signed_out',
  'somebody_presents',
  'step_changed',
  'team_not_empty',
  'too_many_guests',
  'too_many_versions',
  'too_many_templates',
  'unavailable',
  'unknown_person',
  'unsupported_media_type',
  'version_mismatch',
  'vote_over',
  'vote_running',
] as const;

export type ProblemCode = (typeof problemCodes)[number];

/** Error body of the HTTP interface (RFC 9457). The code replaces any human-readable text. */
export const problemSchema = z.object({
  type: z.literal('about:blank'),
  status: z.int().min(400).max(599),
  code: z.enum(problemCodes),
  requestId: z.uuid(),
});

export type Problem = z.infer<typeof problemSchema>;

/** What somebody sends when something does not work. It names neither the person nor the board. */
export const problemReportSchema = z.strictObject({
  /** Number of the request that failed, if there was one. */
  requestId: idSchema.nullable(),
  /** Name and version, for example "Firefox 151". */
  browser: lineSchema(100).min(1),
  /** Of the web app. */
  version: lineSchema(50).min(1),
});
export type ProblemReport = z.infer<typeof problemReportSchema>;
