import { expect, it } from 'vitest';
import { problemSchema } from './service.ts';

const problem = {
  type: 'about:blank',
  status: 404,
  code: 'not_found',
  requestId: '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11',
};

it('with a known code should accept the problem', () => {
  expect(problemSchema.safeParse(problem).success).toBe(true);
});

it('with an unknown code should reject the problem', () => {
  expect(problemSchema.safeParse({ ...problem, code: 'something_else' }).success).toBe(false);
});
