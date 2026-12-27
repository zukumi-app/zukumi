import { expect, it } from 'vitest';
import { isOwnHost } from './origin.ts';

it.each([
  ['127.0.0.1:7440', true],
  ['localhost:7440', true],
  ['[::1]:7440', true],
  ['127.0.0.1:7450', false],
  ['127.0.0.1', false],
  ['board.example.org:7440', false],
  ['localhost:7440.example.org', false],
  ['localhost.example.org:7440', false],
  [undefined, false],
])(
  'ZUG-02 AK2: with a local server and the host %s should tell whether it is meant: %s',
  (host, isOwn) => {
    const publicOrigin = new URL('http://127.0.0.1:7440');

    expect(isOwnHost({ ...(host !== undefined && { host }) }, publicOrigin)).toBe(isOwn);
  },
);

it.each([
  ['board.example.org', true],
  ['localhost', false],
  ['127.0.0.1', false],
  ['other.example.org', false],
])(
  'ZUG-02 AK2: with a public server and the host %s should tell whether it is meant: %s',
  (host, isOwn) => {
    expect(isOwnHost({ host }, new URL('https://board.example.org'))).toBe(isOwn);
  },
);
