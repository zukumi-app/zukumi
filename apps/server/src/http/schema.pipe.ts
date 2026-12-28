import type { PipeTransform } from '@nestjs/common';
import { idSchema, type Id } from '@zukumi/model';
import type { ProblemCode } from '@zukumi/model/service';
import { z } from 'zod';
import { ProblemException } from './problem.ts';

/** Lets only values through that match the schema. Nothing else reads input from outside. */
export class SchemaPipe<T> implements PipeTransform<unknown, T> {
  private readonly schema: z.ZodType<T>;
  private readonly problem: ProblemCode;

  constructor(schema: z.ZodType<T>, problem: ProblemCode = 'invalid_request') {
    this.schema = schema;
    this.problem = problem;
  }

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

/** Several ids of a path at once. */
export function idsPipe<Name extends string>(...names: Name[]): SchemaPipe<Record<Name, Id>> {
  return new SchemaPipe(z.record(z.enum(names), idSchema), 'not_found');
}
