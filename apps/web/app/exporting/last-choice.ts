import { z } from 'zod';
import { remember } from '../session/remember';
import { formats, papers, parts } from './choices';

const lookSchema = z.object({
  scale: z.literal([1, 2, 3]),
  scheme: z.enum(['light', 'dark']),
  background: z.boolean(),
  notePaper: z.enum(['flat', 'raised']),
});
const choices = {
  save: {
    key: 'zukumi-export',
    schema: z.object({ format: z.enum(formats), part: z.enum(parts), look: lookSchema }),
  },
  print: {
    key: 'zukumi-print',
    schema: z.object({
      paper: z.enum(papers),
      isSpread: z.boolean(),
      part: z.enum(parts),
      look: lookSchema,
    }),
  },
} as const;

export type Choice = z.infer<typeof choices.save.schema>;
export type PrintChoice = z.infer<typeof choices.print.schema>;

/** What was exported last in this browser. Null for the first time, or if it makes no sense here. */
export function lastChoice(storage: Pick<Storage, 'getItem'>): Choice | null {
  return read(storage.getItem(choices.save.key), choices.save.schema);
}

export function lastPrint(storage: Pick<Storage, 'getItem'>): PrintChoice | null {
  return read(storage.getItem(choices.print.key), choices.print.schema);
}

export function rememberChoice(storage: Pick<Storage, 'setItem'>, choice: Choice): void {
  remember(storage, choices.save.key, JSON.stringify(choice));
}

export function rememberPrint(storage: Pick<Storage, 'setItem'>, choice: PrintChoice): void {
  remember(storage, choices.print.key, JSON.stringify(choice));
}

function read<T>(stored: string | null, schema: z.ZodType<T>): T | null {
  if (stored === null) return null;
  return z.string().transform(parsed).pipe(schema).safeParse(stored).data ?? null;
}

function parsed(text: string, context: z.RefinementCtx): unknown {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'not JSON' });
    return z.NEVER;
  }
}
