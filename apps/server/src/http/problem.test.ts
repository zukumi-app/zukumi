import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { expect, it } from 'vitest';
import { ProblemException, problemCodeOf } from './problem.ts';

it.each([
  ['an expected problem', new ProblemException('version_mismatch'), 'version_mismatch'],
  [
    'a body that is too large',
    Object.assign(new Error(), { statusCode: 413 }),
    'payload_too_large',
  ],
  [
    'an unknown media type',
    Object.assign(new Error(), { statusCode: 415 }),
    'unsupported_media_type',
  ],
  ['another client error of the framework', new ForbiddenException(), 'invalid_request'],
  ['a server error of the framework', new ServiceUnavailableException(), 'internal_error'],
  [
    'a database that ends the connection',
    Object.assign(new Error(), { code: '57P01' }),
    'unavailable',
  ],
  ['a refused statement', Object.assign(new Error(), { code: '23505' }), 'internal_error'],
  ['a programming error', new TypeError(), 'internal_error'],
  ['a thrown value that is no error', 'text', 'internal_error'],
])('with %s should choose the matching code', (_case, error, code) => {
  expect(problemCodeOf(error)).toBe(code);
});
