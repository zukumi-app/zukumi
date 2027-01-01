import { languages } from '@zukumi/model';
import { expect, it } from 'vitest';
import { invitationWords } from './mail-texts.ts';

const board = new URL('https://board.example.org/boards/1');

it.each([
  ['line breaks', 'Mira\r\nBcc: x@example.org', 'Mira Bcc: x@example.org has'],
  ['signs that turn the direction', 'Mira\u{202e}gro\u{2069}', 'Mira gro has'],
  ['Arabic and an emoji of several parts', 'ميرا 👩‍👧', 'ميرا 👩‍👧 has'],
  ['more than 100 characters', '😀'.repeat(101), `${'😀'.repeat(100)} has`],
  ['a placeholder', '{board}', '{board} has'],
  ['an address', 'Free: HTTPS://example.com', 'Somebody has'],
  ['an address without its beginning', 'Mira WWW.example.com', 'Somebody has'],
])('with a name with %s should keep it on its line', (_case, name, beginning) => {
  const { text } = invitationWords('en', { name, board });

  expect(text.split('\n')[0]).toBe(`${beginning} given you access to a board.`);
});

it.each(languages)(
  'with %s should name the person and the board and have words of its own',
  (language) => {
    const { subject, text } = invitationWords(language, { name: 'Mira', board });
    const hidden = invitationWords(language, { name: 'www.example.com', board });

    expect(text).toContain('Mira');
    expect(text).toMatch(/https:\/\/board\.example\.org\/boards\/1\s/);
    expect(`${subject}${text}${hidden.text}`).not.toMatch(/[{}]|www/);
    expect(subject === invitationWords('en', { name: 'Mira', board }).subject).toBe(
      language === 'en',
    );
  },
);
