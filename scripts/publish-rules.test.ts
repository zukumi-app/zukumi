import { expect, it } from 'vitest';
import {
  findInCommit,
  findInFile,
  findInText,
  judge,
  parseExceptions,
  parseWords,
  type Finding,
  shownName,
} from './publish-rules.ts';

// Everything that looks like a leak is put together at runtime, so that this file does not look like
// one itself. All names are invented.
const filler = 'a1b2c3d4e5'.repeat(4);
const person = ['ada.lovelace', 'engine-works.org'].join('@');
const network = ['registry', 'engine-works', 'internal'].join('.');

const problemsOf = (findings: readonly Finding[]) => findings.map(({ problem }) => problem);
const file = (path: string, content: string | Buffer = 'text') => ({
  path,
  content: Buffer.from(content),
});

it.each([
  ['private key', `-----BEGIN RSA ${['PRIVATE', 'KEY'].join(' ')}-----`],
  ['private key', `-----BEGIN SSH2 ENCRYPTED ${['PRIVATE', 'KEY'].join(' ')}-----`],
  ['private key', `-----BEGIN PGP ${['PRIVATE', 'KEY'].join(' ')} BLOCK-----`],
  ['token for a service', `token: glpat-${filler}`],
  ['token for a service', `AIza${'aB3-_'.repeat(7)}`],
  ['token for a service', `https://${['hooks', 'slack', 'com'].join('.')}/services/T0${filler}`],
  ['token for a service', `sk_live_${filler}`],
  ['token for a service', `ATATT3x${filler}`],
  ['token for a service', `glsa_${filler}`],
  ['token in a header', `Authorization: Bearer ${filler}`],
  ['signed token', `eyJ${filler}.eyJ${filler}.${filler}`],
  ['password in an address', `postgres://app:${filler}@db.example.org/app`],
  ['assigned secret', `const password = '${filler}';`],
  ['assigned secret', `password: "${['k4tze', 'mit#Hut'].join('!')}"`],
  ['assigned secret', `AWS_SECRET_ACCESS_KEY = "${filler}"`],
  ['token in an address', `https://${filler}@example.org/page`],
  ['path of a home directory', ['', 'Users', 'ada', 'notes.md'].join('/')],
  ['path of a home directory', ['', 'home', 'ada'].join('/')],
  ['path of a home directory', ['C:', '', 'Users', '', 'ada'].join('\\')],
  ['path of a home directory', ['', 'Users', 'ada', 'notes'].join('-')],
  ['mail address', person],
  ['mail address', `by/${person}`],
  ['mail address', ['ada', 'test-works.org'].join('@')],
  ['mail address', ['ada', 'test.engine-works.org'].join('@')],
  ['host of an internal network', `https://${network}/npm`],
  ['host of an internal network', `Ask ${network} for it`],
  ['host of an internal network', `http://${['192', '168', '0', '1'].join('.')}`],
  ['host of an internal network', `redis://${['10', '0', '0', '7'].join('.')}:6379`],
  ['host of an internal network', `REDIS_HOST=${['10', '0', '0', '7'].join('.')}`],
  ['picture inside of a text', `url(data:image/png;base64,${filler.repeat(6)})`],
])('with a %s should name line and kind but not the value', (kind, line) => {
  const findings = findInText('a.ts', `first line\n${line}`);

  expect(findings).toContainEqual(
    expect.objectContaining({ path: 'a.ts', line: 2, problem: `looks like a ${kind}` }),
  );
  expect(JSON.stringify(findings)).not.toContain(line);
});

it.each([
  'mailto:mira@example.org',
  'somebody@elsewhere.example',
  'https://user@example.com/',
  'yjs@13.6.33',
  "'@nuxtjs/i18n@10.8.0'",
  'git@github.com:somebody/something.git',
  '1+somebody@users.noreply.github.com',
  'https://somebody@engine-works.org/page',
  'url(data:image/svg+xml;base64,PHN2Zy8+)',
  'The header is called Bearer, followed by the token',
  'this.local.has(connection)',
  '/home/nonroot/app',
  'http://127.0.0.1:7440',
  'postgres://app:local@127.0.0.1:5432/app',
  'DATABASE_PASSWORD_FILE: /credentials/password',
  "const token = 'boardNameOfThePersonWithoutDigits';",
])('with "%s" should find nothing', (line) => {
  expect(findInText('a.ts', line)).toEqual([]);
});

it.each([
  ...['.env', '.env.local', 'apps/server/.env.production', 'dump.sql', 'board.dump', 'server.log'],
  ...['key.pem', 'id_rsa', 'backup.zip', 'trace.har', 'data.sqlite', '.private-words', 'photo.jpg'],
])('with the file %s should not expect it', (path) => {
  expect(problemsOf(findInFile(file(path)))).toEqual(['is not a kind of file to publish']);
});

it.each([
  ...['src/a.ts', 'App.vue', 'docs/a.md', 'compose.yml'],
  ...['Dockerfile', '.githooks/pre-push', 'deploy/zukumi'],
])('with the file %s should accept it', (path) => {
  expect(findInFile(file(path))).toEqual([]);
});

it.each([
  ['compose.yml', 'POSTGRES_PASSWORD: k4tzenklappe'],
  ['compose.yml', '  - api_key=k4tzenklappe'],
  ['compose.yml', 'SECRET_KEY: k4tzen/klappe'],
  ['Dockerfile', 'ENV API_TOKEN=k4tzenklappe'],
  ['deploy/zukumi', 'API_TOKEN=k4tzenklappe'],
])('with a secret without quotes in %s should find it', (path, line) => {
  expect(problemsOf(findInFile(file(path, line)))).toEqual(['looks like a secret in settings']);
});

it.each([
  ['compose.yml', 'DATABASE_PASSWORD_FILE: /credentials/password'],
  ['compose.yml', 'password: $PASSWORD_1'],
  ['compose.yml', 'SECRET_KEY_FILE: run/secrets/key1'],
  ['Dockerfile', 'ENV API_TOKEN_FILE=run/secrets/token1'],
  ['a.ts', 'const token = tokenOfPage2;'],
])('with something else in %s should find nothing', (path, line) => {
  expect(findInFile(file(path, line))).toEqual([]);
});

it('with more than 1 MB should say so', () => {
  expect(problemsOf(findInFile(file('a.json', 'a'.repeat(1_000_001))))).toEqual([
    'is larger than 1 MB',
  ]);
});

it('with exactly 1 MB should accept it', () => {
  expect(findInFile(file('a.json', 'a'.repeat(1_000_000)))).toEqual([]);
});

it.each([
  ['a zero', Buffer.from('a\0b')],
  ['letters of another encoding', Buffer.from('M\u00fcller', 'latin1')],
])('with %s behind the name of a text should say so', (_case, content) => {
  expect(problemsOf(findInFile(file('a.json', content)))).toEqual([
    'is not the text it claims to be',
  ]);
});

function picture(...parts: readonly (readonly [name: string, content: string])[]): Buffer {
  const chunks = parts.map(([name, content]) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(content.length);
    return Buffer.concat([length, Buffer.from(name + content, 'latin1'), Buffer.alloc(4)]);
  });
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), ...chunks]);
}
const plain = picture(['IHDR', 'size'], ['pHYs', 'density'], ['IDAT', 'pixels'], ['IEND', '']);

it('with a picture of nothing but pixels should accept it', () => {
  expect(findInFile(file('a.png', plain))).toEqual([]);
});

it.each([
  ['a text', picture(['IHDR', ''], ['tEXt', 'Author'], ['IEND', '']), 'has metadata'],
  ['the data of a camera', picture(['IHDR', ''], ['eXIf', 'place'], ['IEND', '']), 'has metadata'],
  [
    'something after its end',
    Buffer.concat([plain, Buffer.from('more')]),
    'has something after its end',
  ],
  ['no end', picture(['IHDR', '']), 'is not the picture it claims to be'],
  ['other content', Buffer.from('text'), 'is not the picture it claims to be'],
])('with a picture that has %s should say so', (_case, content, problem) => {
  expect(problemsOf(findInFile(file('a.png', content)))).toEqual([problem]);
});

it('with a drawing that names its program should say so', () => {
  const drawing = '<svg><metadata>made by somebody</metadata></svg>';

  expect(problemsOf(findInFile(file('a.svg', drawing)))).toEqual(['has metadata']);
});

it('with a drawing of nothing but paths should accept it', () => {
  expect(findInFile(file('a.svg', '<svg><path d="M0 0h1"/></svg>'))).toEqual([]);
});

const noreply = { name: 'somebody', mail: '1+somebody@users.noreply.github.com' };
const id = 'c'.repeat(40);
const commit = { id, people: [noreply], message: 'feat: add notes', signatures: [] };

it.each([
  ['the author', [{ name: 'somebody', mail: person }, noreply]],
  ['whoever committed it', [noreply, { name: 'somebody', mail: person }]],
  ['nobody at all', [{ name: '', mail: '' }]],
])('with the mail address of %s in a commit should refuse it', (_case, people) => {
  const findings = findInCommit({ ...commit, people });

  expect(problemsOf(findings)).toEqual(['does not use the noreply address of GitHub']);
  expect(JSON.stringify(findings)).not.toContain(person);
});

it('with a merge made by GitHub should accept it', () => {
  const people = [noreply, { name: 'GitHub', mail: 'noreply@github.com' }];

  expect(findInCommit({ ...commit, people })).toEqual([]);
});

it('with a mail address in the message of a commit should find it', () => {
  const findings = findInCommit({ ...commit, message: `fix: it\n\nReported-by: ${person}` });

  expect(problemsOf(findings)).toEqual(['looks like a mail address']);
});

const [own, foreign] = [
  { kind: 'ssh', key: 'own' },
  { kind: 'ssh', key: 'foreign' },
] as const;
const other = { kind: 'other' } as const;
const here = { ownKey: 'own', isKnown: true };
const nowhere = { ownKey: undefined, isKnown: true };
const onGitHub = { ownKey: undefined, isKnown: false };

it.each([
  ['another key than the one of the repository', [foreign], here],
  ['another kind of key', [other], here],
  ['its own key and another one', [own, foreign], here],
  ['a key, but the repository names none', [own], nowhere],
  ['another kind of key where the own one is unknown', [other], onGitHub],
])('with a commit signed with %s should refuse it', (_case, signatures, signing) => {
  expect(problemsOf(findInCommit({ ...commit, signatures }, [], signing))).toEqual([
    'is signed with another key than the one of this repository',
  ]);
});

it.each([
  ['the key of the repository', [own], here],
  ['a key of the right kind where the own one is unknown', [foreign], onGitHub],
])('with a commit signed with %s should accept it', (_case, signatures, signing) => {
  expect(findInCommit({ ...commit, signatures }, [], signing)).toEqual([]);
});

it('with addresses in the commit of a contribution should only give hints', () => {
  const people = [{ name: 'somebody', mail: person }];
  const message = `fix: it\n\nSigned-off-by: ${person}`;

  const { open, hints } = judge(
    findInCommit({ ...commit, people, message, signatures: [other], isContribution: true }),
    [],
  );

  expect(open).toEqual([]);
  expect(problemsOf(hints)).toEqual([
    'does not use the noreply address of GitHub',
    'is signed with another key than the one of this repository',
    'looks like a mail address',
  ]);
});

it('with a secret in the commit of a contribution should still refuse it', () => {
  const message = `fix: it\n\nglpat-${filler}`;

  const { open } = judge(findInCommit({ ...commit, message, isContribution: true }), []);

  expect(problemsOf(open)).toEqual(['looks like a token for a service']);
});

const words = parseWords('# people\n\nLovelace\nEngine Works\n');

it.each([
  'by LOVELACE',
  'Engine works',
  'lovelace-notes',
  'class AdaLovelace',
  'the Engine\nWorks',
])('with "%s" and the word on the local list should find it without repeating it', (line) => {
  const findings = findInText('a.md', line, words);

  expect(problemsOf(findings)).toEqual(['contains a word of the local list']);
  expect(JSON.stringify(findings).toLowerCase()).not.toContain('lovelace');
});

it('with letters put together in another way should still find the word', () => {
  const [apart, whole] = ['Mu\u0308ller', 'M\u00fcller'];

  expect(findInText('a.md', apart, parseWords(whole))).toHaveLength(1);
  expect(findInText('a.md', whole, parseWords(apart))).toHaveLength(1);
});

it('with a name that goes on in the next line should name the line it starts in', () => {
  expect(findInText('a.md', 'first\nthe Engine\nWorks', words)[0]?.line).toBe(2);
});

it('with a word of the local list inside of another one should find nothing', () => {
  expect(findInText('a.md', 'Lovelaces', words)).toEqual([]);
});

it.each([
  ['name of a file', () => findInFile(file('docs/lovelace.md'), words)],
  ['name in a commit', () => findInCommit({ ...commit, message: 'Thanks, Lovelace' }, words)],
])('with a word of the local list as %s should find it', (_case, find) => {
  expect(problemsOf(find()).join()).toContain('contains a word of the local list');
});

const [found] = findInText('a.md', person);
if (found === undefined) throw new Error('Nothing was found');
const exception = { ...found, reason: 'Belongs to an invented person' };

it('with an exception should let through exactly this finding', () => {
  expect(judge([found], [exception])).toEqual({
    ...{ open: [], hints: [], unused: [] },
    allowed: [exception],
  });
});

it.each([
  ['another value', { ...found, mark: 'another' }],
  ['another file', { ...found, path: 'b.md' }],
  ['another problem', { ...found, problem: 'looks like a private key' }],
])('with an exception and %s should still refuse it', (_case, variant) => {
  expect(judge([variant], [exception])).toEqual({
    ...{ open: [variant], hints: [], allowed: [] },
    unused: [exception],
  });
});

it('with an exception for a word of the local list should refuse it, because it would show the place', () => {
  const problem = 'contains a word of the local list';

  expect(() => parseExceptions(JSON.stringify([{ ...exception, problem }]))).toThrow(
    'show everybody',
  );
});

it.each([
  ['no reason', [{ ...exception, reason: undefined }]],
  ['a reason that says nothing', [{ ...exception, reason: ' ok ' }]],
  ['no mark', [{ ...exception, mark: '' }]],
  ['something else than a list', {}],
])('with exceptions that have %s should refuse the whole file', (_case, content) => {
  expect(() => parseExceptions(JSON.stringify(content))).toThrow('Each exception needs');
});

it('with a secret in a name should not show the name', () => {
  expect(shownName(`docs/glpat-${filler}.md`)).not.toContain(filler);
  expect(shownName('docs/roadmap.md')).toBe('docs/roadmap.md');
});
