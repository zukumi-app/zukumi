import { expect, it } from 'vitest';
import { describeError } from './log.ts';

it('with an error should keep name, code and frames but not the message', () => {
  const error = Object.assign(new TypeError('Key (email)=(someone@example.org) exists'), {
    code: '23505',
  });

  const description = describeError(error);

  expect(description).toMatchObject({ error: 'TypeError', errorCode: '23505' });
  expect(JSON.stringify(description)).not.toContain('someone@example.org');
});

it('with a cause should describe it the same way', () => {
  const error = new Error('Outer content', { cause: new RangeError('Inner content') });

  const description = describeError(error);

  expect(description).toMatchObject({ error: 'Error', cause: { error: 'RangeError' } });
  expect(JSON.stringify(description)).not.toContain('content');
});

it('with a message that looks like a stack should still drop it', () => {
  const description = describeError(new Error('first line\nsecond line of content'));

  expect(JSON.stringify(description)).not.toContain('content');
});

it('with a thrown value that is no error should name its type only', () => {
  expect(describeError('board name')).toEqual({ error: 'string' });
});
