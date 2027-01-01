import { expect, it } from 'vitest';
import { encodeMail, isMailAddress, type Mail } from './message.ts';

const mail: Mail = {
  id: '0193f2a0-0000-7000-8000-000000000001',
  from: 'zukumi@board.example.org',
  to: 'mira@example.org',
  subject: 'Invitation to a board in Zukumi',
  text: 'Mira has given you access.\nOpen the board',
  writtenAt: new Date('2026-12-30T12:05:00.000Z'),
};

/** What a mail program shows, read from the lines as they travel. */
function read(encoded: string): { head: string[]; words: string[]; text: string } {
  const [head = '', body = ''] = encoded.split('\r\n\r\n');
  const lines = head.replaceAll('\r\n ', ' ').split('\r\n');
  return {
    head: lines.filter((line) => !line.startsWith('Subject:')),
    words: [...head.matchAll(/=\?utf-8\?B\?([^?]*)\?=/g)].map(([, word = '']) =>
      Buffer.from(word, 'base64').toString('utf8'),
    ),
    text: Buffer.from(body, 'base64').toString('utf8'),
  };
}

it('with a mail should name both sides, the time and that no person wrote it', () => {
  expect(read(encodeMail(mail))).toEqual({
    head: [
      'From: Zukumi <zukumi@board.example.org>',
      'To: <mira@example.org>',
      'Date: Wed, 30 Dec 2026 12:05:00 +0000',
      'Message-ID: <0193f2a0-0000-7000-8000-000000000001@board.example.org>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      'Auto-Submitted: auto-generated',
    ],
    words: [mail.subject],
    text: 'Mira has given you access.\r\nOpen the board',
  });
});

it.each(['🎉🚀'.repeat(20), 'دعوة إلى لوحة '.repeat(12), 'ä\r\nBcc: jonas@example.org'])(
  'with the subject %j should keep every character whole and every line short',
  (subject) => {
    const encoded = encodeMail({ ...mail, subject });

    // A character split between two words would come back as two broken ones.
    expect(read(encoded).words.join('')).toBe(subject);
    expect(encoded).not.toContain('Bcc');
    for (const line of encoded.split('\r\n')) expect(line.length).toBeLessThanOrEqual(76);
  },
);

it('with a long text and dots should begin no line with a dot', () => {
  const encoded = encodeMail({ ...mail, text: '.\r\n.hidden\n'.repeat(200) });

  expect(encoded).not.toMatch(/^\./m);
  expect(read(encoded).text).toBe('.\r\n.hidden\r\n'.repeat(200));
});

it.each([
  ['mira@example.org', true],
  ['mira+board@example.org', true],
  ['mira@example.org\r\nRCPT TO:<jonas@example.org>', false],
  ['mira@example.org\n', false],
  ['<mira@example.org>', false],
  ['mira@example.org, jonas@example.org', false],
  ['Mira (mira@example.org)', false],
  ['mira@exämple.org', false],
  [`${'m'.repeat(250)}@example.org`, false],
  ['', false],
])('with %j as an address should say %s', (value, isValid) => {
  expect(isMailAddress(value)).toBe(isValid);
});
