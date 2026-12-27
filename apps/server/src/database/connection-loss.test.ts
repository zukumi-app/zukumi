import { expect, it } from 'vitest';
import { isConnectionLoss } from './connection-loss.ts';

const withCode = (code: string): Error => Object.assign(new Error('Any message'), { code });

it.each([
  ['a connection ended by the administrator', withCode('57P01'), true],
  ['a database that is still starting', withCode('57P03'), true],
  ['a connection that failed', withCode('08006'), true],
  ['no room for another connection', withCode('53300'), true],
  ['a refused connection', withCode('ECONNREFUSED'), true],
  ['a connection that ended without a word', new Error('Connection terminated unexpectedly'), true],
  ['no free connection in time', new Error('timeout exceeded when trying to connect'), true],
  ['a statement that took too long', withCode('57014'), false],
  ['a value that exists already', withCode('23505'), false],
  ['a deadlock', withCode('40P01'), false],
  ['a programming error', new TypeError('Connection is not a function'), false],
  ['a thrown value that is no error', 'Connection terminated', false],
])('with %s should tell whether the database was out of reach', (_case, error, expected) => {
  expect(isConnectionLoss(error)).toBe(expected);
});
