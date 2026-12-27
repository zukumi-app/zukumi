import { z } from 'zod';
import { idSchema } from './base.ts';
import { boardSummarySchema } from './http.ts';
import { projectSchema, teamSchema } from './workspace.ts';

export const searchTextSchema = z.string().trim().min(1).max(200);

/** Below this length only names are searched, because nearly every text would match. */
export const shortestContentSearch = 3;

const hitSchema = z.object({
  type: z.enum(['name', 'object', 'comment']),
  /** Object or comment. `null` for the name of the board. */
  target: idSchema.nullable(),
  /** Part of the text around the match. */
  text: z.string(),
});
export type SearchResultHit = z.infer<typeof hitSchema>;

export const searchResultsSchema = z.object({
  boards: z.array(
    z.object({ board: boardSummarySchema, hits: z.array(hitSchema), hasMoreHits: z.boolean() }),
  ),
  /** Only with the first page of boards. */
  teams: z.array(teamSchema),
  projects: z.array(projectSchema.extend({ team: teamSchema.pick({ id: true, name: true }) })),
  next: z.string().nullable(),
});
export type SearchResults = z.infer<typeof searchResultsSchema>;
