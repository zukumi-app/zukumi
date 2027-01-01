import { appendFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { root, zukumi } from './deploy-support.ts';

const mailFile = new URL('../deploy/mail.yml', import.meta.url);

it.each([
  ['nothing about mail', '', true, false],
  [
    'a version from before there was mail',
    'MAIL_URL=smtp://a@mail.example.org:587\n',
    false,
    false,
  ],
  ['a mail server', 'MAIL_URL=smtp://a@mail.example.org:587\n', true, true],
])('with %s should only ask for the file if it is needed and there', (...given) => {
  const [, settings, isThere, isAsked] = given;
  if (isThere) copyFileSync(mailFile, join(root, 'deploy', 'mail.yml'));
  appendFileSync(join(root, 'deploy', 'settings.env'), settings);

  const { status } = zukumi('start');

  const calls = readFileSync(join(root, 'calls'), 'utf8');
  expect(status).toBe(0);
  expect(calls.includes('--file deploy/mail.yml')).toBe(isAsked);
});
