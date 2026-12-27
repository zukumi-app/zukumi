import { z } from 'zod';
import { idSchema } from './base.ts';

const reportedObject = { object: idSchema };
const reportedComment = { thread: idSchema, comment: idSchema };

/** Somebody finds something unacceptable. Who that is, is stored nowhere. */
export const reportSchema = z.union([
  z.strictObject(reportedObject),
  z.strictObject(reportedComment),
]);
export type Report = z.infer<typeof reportSchema>;

/**
 * Open reports, for people who may moderate. The latest comes first. A new one appears some minutes
 * later, because everybody can see who has just selected the object.
 */
export const boardReportsSchema = z.object({
  reports: z.array(
    z.union([
      z.object({
        id: idSchema,
        ...reportedObject,
        /** Taken out of the board, but not deleted. */
        isHidden: z.literal(true).exactOptional(),
      }),
      z.object({ id: idSchema, ...reportedComment }),
    ]),
  ),
});
export type BoardReports = z.infer<typeof boardReportsSchema>;
