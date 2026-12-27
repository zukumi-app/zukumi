import type { PipeTransform } from '@nestjs/common';
import { idSchema, type ProblemCode } from '@zukumi/model';
import { z } from 'zod';
import { ProblemException } from './problem.ts';

/** Lets only values through that match the schema. Nothing else reads input from outside. */
export class SchemaPipe<T> implements PipeTransform<unknown, T> {
  constructor(
    private readonly schema: z.ZodType<T>,
    private readonly problem: ProblemCode = 'invalid_request',
  ) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new ProblemException(this.problem);
    return result.data;
  }
}

/** Version in the form HTTP uses it, for example `"3"`. */
export const versionTagPipe = new SchemaPipe(
  z
    .string()
    .regex(/^"\d{1,9}"$/)
    .transform((tag) => Number(tag.slice(1, -1))),
);

/** An id that cannot exist gets the same answer as one that does not exist. */
export const idPipe = new SchemaPipe(idSchema, 'not_found');
