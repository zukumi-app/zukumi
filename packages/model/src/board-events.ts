import { z } from 'zod';
import { idSchema } from './base.ts';
import { pageSchema, personRefSchema } from './http.ts';
import { rightSchema } from './rights.ts';
import { linkRightSchema } from './sharing.ts';

/**
 * What the history of a board tells. Codes and values only, the browser makes the sentences. Nobody
 * learns from it who has worked how much.
 */
export const boardHappeningSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renamed'), name: z.string() }),
  /** The person is named beside the event. `null`: only what applies to everybody still counts. */
  z.object({ kind: z.literal('access_changed'), right: rightSchema.nullable() }),
  /** For all members of the team. */
  z.object({ kind: z.literal('team_access_changed'), right: rightSchema }),
  /** With what all members there may do. A team it was in before has lost it. */
  z.object({ kind: z.literal('moved_to_team'), right: rightSchema }),
  z.object({ kind: z.literal('taken_out_of_team') }),
  /** Within the team. People can have access through a project. */
  z.object({ kind: z.literal('project_changed') }),
  z.object({ kind: z.literal('link_created'), right: linkRightSchema }),
  z.object({ kind: z.literal('link_revoked') }),
  /** Without a name if the version is gone or the reader may not see versions. */
  z.object({ kind: z.literal('version_kept'), name: z.string().nullable() }),
  /** When the version was made that somebody has brought back. */
  z.object({ kind: z.literal('version_restored'), madeAt: z.iso.datetime() }),
  z.object({ kind: z.literal('round_started') }),
  /** The question is empty while the frame it is about is hidden. */
  z.object({ kind: z.literal('vote_started'), question: z.string() }),
  z.object({ kind: z.literal('trashed') }),
  z.object({ kind: z.literal('taken_from_trash') }),
]);
export type BoardHappening = z.infer<typeof boardHappeningSchema>;

export const boardEventSchema = z.object({
  id: idSchema,
  at: z.iso.datetime(),
  /** `null` if the person no longer exists. */
  by: personRefSchema.nullable(),
  /** Whose access has changed. */
  person: personRefSchema.nullable(),
  happening: boardHappeningSchema,
});
export type BoardEvent = z.infer<typeof boardEventSchema>;

export const boardEventPageSchema = pageSchema(boardEventSchema);
