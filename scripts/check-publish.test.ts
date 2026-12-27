import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

// Each case starts git and the check several times, which takes long on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

const script = join(import.meta.dirname, 'check-publish.ts');
const hooks = join(import.meta.dirname, '../.githooks');
// Put together at runtime and invented, so that this file does not look like a leak itself.
const person = ['ada.lovelace', 'engine-works.org'].join('@');
const noreply = '1+ada@users.noreply.github.com';

let folder: string;

/** Nothing from the machine or from a hook that runs these tests may decide what happens here. */
const environment = (mail: string) => ({
  PATH: process.env.PATH,
  HOME: folder,
  GIT_CONFIG_NOSYSTEM: '1',
  ...{ GIT_AUTHOR_NAME: 'ada', GIT_AUTHOR_EMAIL: mail },
  ...{ GIT_COMMITTER_NAME: 'ada', GIT_COMMITTER_EMAIL: mail },
});

function git(parameters: readonly string[], mail = noreply): string {
  return execFileSync('git', parameters, {
    ...{ cwd: folder, encoding: 'utf8', env: environment(mail) },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function put(path: string, content: string): void {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), content);
}

function commit(path: string, content: string, mail = noreply): string {
  put(path, content);
  git(['add', '--all']);
  git(['commit', '--quiet', '--message', 'feat: change something'], mail);
  return git(['rev-parse', 'HEAD']);
}

function check(
  mode: string,
  { input = '', mail = noreply } = {},
): { code: number | null; output: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, mode, 'origin'], {
    ...{ cwd: folder, encoding: 'utf8', input, env: environment(mail) },
  });
  return { code: status, output: stdout + stderr };
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'publish-'));
  git(['init', '--quiet', '--initial-branch', 'main']);
  put('scripts/publish-exceptions.json', '[]');
  put('.gitignore', '.env\n.private-words\n.gitconfig\n');
  put('.private-words', 'Quandelbirne\n');
  return () => {
    rmSync(folder, { recursive: true });
  };
});

it('with clean files should pass, also before the first commit', () => {
  git(['config', 'core.hooksPath', '.githooks']);

  expect(check('files')).toEqual({ code: 0, output: 'Publish: ok\n' });
  expect(check('history')).toEqual({ code: 0, output: 'Publish: ok\n' });
});

it('with the hooks turned off should say how to turn them on', () => {
  const { code, output } = check('files');

  expect(code).toBe(0);
  expect(output).toContain('note: the hooks are off, "pnpm hooks" turns them on');
});

it('with a file git would add should refuse it, but not look into ignored ones', () => {
  put('.env', person);
  put('notes.md', `first\n${person}`);

  const { code, output } = check('files');

  expect(code).toBe(1);
  expect(output).toContain('notes.md:2 looks like a mail address');
  expect(output).not.toContain('.env');
  expect(output).not.toContain(person);
});

it('with something staged should judge what is staged and not what lies there', () => {
  put('notes.md', person);
  git(['add', 'notes.md']);
  put('notes.md', 'clean again');

  expect(check('staged').output).toContain('notes.md:1 looks like a mail address');
});

it('with something that is not staged should leave it to its own commit', () => {
  put('clean.md', 'clean');
  git(['add', 'clean.md']);
  put('notes.md', person);

  expect(check('staged').code).toBe(0);
});

it('with a private mail address set for git should refuse the commit before it is made', () => {
  put('clean.md', 'clean');
  git(['add', 'clean.md']);

  const { code, output } = check('staged', { mail: person });

  expect(code).toBe(1);
  expect(output).toContain('does not use the noreply address of GitHub');
});

it('with something removed again by a later commit should still find it in the history', () => {
  commit('notes.md', person);
  commit('notes.md', 'clean');

  expect(check('files').code).toBe(0);
  expect(check('history').output).toContain('notes.md:1 looks like a mail address');
});

it('with an older commit under a private mail address should refuse the history', () => {
  const id = commit('a.md', 'a', person);
  commit('b.md', 'b');

  expect(check('history').output).toContain(`commit ${id.slice(0, 12)} does not use`);
});

it('with a contribution merged into the main branch should only give a hint about its address', () => {
  commit('a.md', 'a');
  git(['switch', '--quiet', '--create', 'contribution']);
  const id = commit('b.md', 'b', person);
  git(['switch', '--quiet', 'main']);
  git(['merge', '--quiet', '--no-ff', '--message', 'Merge it', 'contribution']);
  git(['branch', '--quiet', '--delete', 'contribution']);

  const { code, output } = check('history');

  expect(code).toBe(0);
  expect(output).toContain(`hint: commit ${id.slice(0, 12)} does not use the noreply address`);
  expect(output).not.toContain(person);
});

it('with a pull request should give a hint about the address, but refuse what its files contain', () => {
  commit('b.md', 'b', person);
  expect(check('contribution').code).toBe(0);

  commit('notes.md', person, person);

  const { code, output } = check('contribution');
  expect(code).toBe(1);
  expect(output).toContain('notes.md:1 looks like a mail address');
});

const nothing = '0'.repeat(40);
/** What git tells the hook: what is sent, and what the other side has. */
const pushed = (object: string, { name = 'main', there = nothing } = {}) =>
  `refs/heads/${name} ${object} refs/heads/${name} ${there}\n`;

it('with a push should check every commit the other side does not have yet', () => {
  commit('notes.md', person);
  const last = commit('notes.md', 'clean');

  expect(check('push', { input: pushed(last) }).output).toContain('looks like a mail address');
});

it('with a push should not judge commits again that are published already', () => {
  const there = commit('notes.md', 'old', person);
  const last = commit('notes.md', 'new');

  expect(check('push', { input: pushed(last, { there }) })).toEqual({
    ...{ code: 0, output: 'Publish: ok\n' },
  });
});

it('with commits fetched from elsewhere should not take them for published', () => {
  commit('notes.md', 'old', person);
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  const last = commit('notes.md', 'new');

  expect(check('push', { input: pushed(last) }).code).toBe(1);
});

it('with something on the other side that is not here should check everything', () => {
  commit('notes.md', 'old', person);
  const last = commit('notes.md', 'new');

  expect(check('push', { input: pushed(last, { there: 'a'.repeat(40) }) }).code).toBe(1);
});

it('with a push should check all files once more, also those that are published already', () => {
  const there = commit('notes.md', person);
  const last = commit('clean.md', 'clean');

  expect(check('push', { input: pushed(last, { there }) }).output).toContain(
    'looks like a mail address',
  );
});

it('with a tag that names a person should refuse the push', () => {
  commit('clean.md', 'clean');
  git(['tag', '--annotate', 'v1', '--message', 'First'], person);

  const { output } = check('push', { input: pushed(git(['rev-parse', 'v1'])) });

  expect(output).toContain('does not use the noreply address of GitHub');
});

it('with a branch deleted on the other side should have nothing to check', () => {
  expect(check('push', { input: `(delete) ${nothing} refs/heads/old ${nothing}\n` }).code).toBe(0);
});

it('with a local list should find its words in files and names of branches', () => {
  const last = commit('notes.md', 'by Quandelbirne');

  const { output } = check('push', { input: pushed(last, { name: 'quandelbirne' }) });

  expect(output).toContain('notes.md:1 contains a word of the local list');
  expect(output).toContain('refs/heads/quandelbirne:1 contains a word of the local list');
});

it('with a local list that git would publish should stop', () => {
  put('.gitignore', '');

  expect(check('files')).toMatchObject({
    code: 1,
    output: expect.stringContaining('Git would publish') as string,
  });
});

it.each([
  [
    'no local list',
    () => {
      rmSync(join(folder, '.private-words'));
    },
  ],
  [
    'an empty one',
    () => {
      put('.private-words', '');
    },
  ],
  [
    'one with nothing but a comment',
    () => {
      put('.private-words', '# names\n\n');
    },
  ],
])('with %s should refuse in both hooks and only tell in every other case', (_case, change) => {
  change();
  const last = commit('clean.md', 'clean');

  const hooks = [check('staged'), check('push', { input: pushed(last) })];
  const others = ['files', 'history', 'contribution'].map((mode) => check(mode));

  for (const { code, output } of hooks) {
    expect(code).toBe(1);
    expect(output).toContain('Refused, names were not checked');
    expect(output).toContain('or only "none" if there is nothing to protect');
  }
  for (const { code, output } of others) {
    expect(code).toBe(0);
    expect(output).toContain('note: names were not checked');
  }
});

it('with no local list and the project of somebody else should refuse the push as well', () => {
  git(['config', 'user.email', '1+grace@users.noreply.github.com']);
  put('package.json', JSON.stringify({ repository: 'ada/board' }));
  rmSync(join(folder, '.private-words'));
  const last = commit('clean.md', 'clean');

  const { code, output } = check('push', { input: pushed(last) });

  expect(code).toBe(1);
  expect(output).toContain('Refused, names were not checked');
});

it.each(['# nothing to protect\nnone\n', 'None', 'NONE\n'])(
  'with only %j on the local list should pass everywhere without a note about names',
  (list) => {
    put('.private-words', list);
    const last = commit('clean.md', 'none of this is secret');

    const results = [
      check('push', { input: pushed(last) }),
      ...['staged', 'files', 'history'].map((mode) => check(mode)),
    ];

    for (const { code, output } of results) {
      expect(code).toBe(0);
      expect(output).not.toContain('names were not checked');
    }
  },
);

it.each(['Quandelbirne\n', 'none\nQuandelbirne\n'])(
  'with the local list %j should refuse a push that contains the name',
  (list) => {
    put('.private-words', list);
    const last = commit('notes.md', 'by Quandelbirne');

    const { code, output } = check('push', { input: pushed(last) });

    expect(code).toBe(1);
    expect(output).toContain('notes.md:1');
    expect(output).not.toContain('Quandelbirne');
  },
);

it('with something on another branch or behind a tag should find it in the history', () => {
  commit('a.md', 'a');
  git(['switch', '--quiet', '--create', 'other']);
  commit('notes.md', person);
  git(['tag', 'v1']);
  git(['switch', '--quiet', 'main']);
  git(['branch', '--delete', '--force', 'other']);

  expect(check('history').output).toContain('notes.md:1 looks like a mail address');
});

it('with the text of a tag should check it in the history as well', () => {
  commit('a.md', 'a');
  git(['tag', '--annotate', 'v1', '--message', `Thanks to ${person}`]);

  expect(check('history').output).toContain('looks like a mail address');
});

it('with the same content once under another name should check that name too', () => {
  put('clean.md', 'same');
  put('server.log', 'same');
  git(['add', '--all']);
  git(['commit', '--quiet', '--message', 'feat: add both']);
  git(['rm', '--quiet', 'server.log']);
  git(['commit', '--quiet', '--message', 'fix: remove one']);

  expect(check('history').output).toContain('server.log is not a kind of file to publish');
});

it.each(['history', 'contribution'])(
  'with a repository git cannot read should stop %s instead of finding nothing',
  (mode) => {
    commit('a.md', 'a');
    rmSync(join(folder, '.git/objects'), { recursive: true });

    expect(check(mode).code).toBe(1);
  },
);

it('with only a part of the history should stop instead of judging the rest', () => {
  commit('a.md', 'a', person);
  commit('b.md', 'b');
  git(['clone', '--quiet', '--depth', '1', `file://${folder}`, 'part']);
  put('part/.private-words', 'Quandelbirne\n');

  const { status, stderr } = spawnSync(process.execPath, [script, 'history'], {
    ...{ cwd: join(folder, 'part'), encoding: 'utf8', env: environment(noreply) },
  });

  expect(status).toBe(1);
  expect(stderr).toContain('Only a part of the history is here');
});

const foreignKey = 'is signed with another key than the one of this repository';

/** Makes a pair of keys that only lives as long as the test. */
function createKey(name: string): string {
  const path = join(folder, '.git', name);
  const parameters = ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', path];
  execFileSync('ssh-keygen', parameters, { stdio: 'ignore' });
  return path;
}

function signWith(key: string, scope: '--local' | '--global'): void {
  git(['config', scope, 'user.signingKey', key]);
  git(['config', scope, 'gpg.format', 'ssh']);
  git(['config', scope, 'commit.gpgSign', 'true']);
}

it('with commits and tags signed with the key of the repository should accept them everywhere', () => {
  signWith(`${createKey('own')}.pub`, '--local');
  put('clean.md', 'clean');
  git(['add', 'clean.md']);
  expect(check('staged').output).toBe('Publish: ok\n');

  const last = commit('clean.md', 'clean');
  git(['tag', '--sign', 'v1', '--message', 'First']);
  const input = pushed(last) + pushed(git(['rev-parse', 'v1']), { name: 'v1' });

  expect(git(['cat-file', 'commit', 'HEAD'])).toContain('BEGIN SSH SIGNATURE');
  expect(check('push', { input }).output).toBe('Publish: ok\n');
  expect(check('history').output).toBe('Publish: ok\n');
});

it('with the private part named as the key should only read the public one', () => {
  const key = createKey('own');
  signWith(key, '--local');
  const last = commit('clean.md', 'clean');
  rmSync(key);

  expect(check('push', { input: pushed(last) }).code).toBe(0);
});

it('with a commit signed with another key should refuse it', () => {
  signWith(`${createKey('foreign')}.pub`, '--local');
  const last = commit('clean.md', 'clean');
  signWith(`${createKey('own')}.pub`, '--local');

  expect(check('push', { input: pushed(last) }).output).toContain(foreignKey);
  expect(check('history').output).toContain(foreignKey);
});

it('with a tag signed with another key should refuse it', () => {
  signWith(`${createKey('foreign')}.pub`, '--local');
  git(['config', '--local', 'commit.gpgSign', 'false']);
  commit('clean.md', 'clean');
  git(['tag', '--sign', 'v1', '--message', 'First']);
  signWith(`${createKey('own')}.pub`, '--local');

  expect(check('push', { input: pushed(git(['rev-parse', 'v1'])) }).output).toContain(foreignKey);
});

it('with only the key a person uses everywhere should refuse the next commit and the push', () => {
  signWith(`${createKey('everywhere')}.pub`, '--global');
  put('clean.md', 'clean');
  git(['add', 'clean.md']);
  expect(check('staged').output).toContain(foreignKey);

  const last = commit('clean.md', 'clean');

  expect(check('push', { input: pushed(last) }).output).toContain(foreignKey);
});

it('with commits signed in the usual way of git should refuse the next one', () => {
  put('clean.md', 'clean');
  git(['add', 'clean.md']);
  git(['config', 'commit.gpgSign', 'true']);

  expect(check('staged').output).toContain(foreignKey);
});

/** Puts a commit in place that git itself would not write. */
function rewrite(change: (content: string) => string): void {
  const content = change(git(['cat-file', 'commit', 'HEAD']));
  const id = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
    ...{ cwd: folder, encoding: 'utf8', input: `${content}\n`, env: environment(noreply) },
  }).trim();
  git(['update-ref', 'refs/heads/main', id]);
}

it('with a signature nobody can read should refuse it', () => {
  commit('clean.md', 'clean');
  rewrite((content) => content.replace('\n\n', '\ngpgsig something else\n\n'));

  expect(check('history').output).toContain(foreignKey);
});

it('with a commit made and signed by GitHub should accept it', () => {
  signWith(`${createKey('own')}.pub`, '--local');
  commit('clean.md', 'clean');
  rewrite((content) =>
    content
      .replaceAll('SSH SIGNATURE', 'PGP SIGNATURE')
      .replace(/^committer .*>/m, 'committer GitHub <noreply@github.com>'),
  );

  expect(check('history')).toEqual({ code: 0, output: 'Publish: ok\n' });
});

it('with no key named, as on GitHub, should accept keys of SSH and refuse all others', () => {
  signWith(`${createKey('own')}.pub`, '--local');
  commit('clean.md', 'clean');
  git(['config', '--local', '--unset', 'user.signingKey']);
  expect(check('history').code).toBe(0);

  rewrite((content) => content.replaceAll('SSH SIGNATURE', 'PGP SIGNATURE'));

  expect(check('history').output).toContain(foreignKey);
});

function markIn(output: string): string {
  return /mark (\w+)/.exec(output)?.[1] ?? '';
}

it('with an exception should pass, but say what it lets through and why', () => {
  put('notes.md', person);
  const problem = 'looks like a mail address';
  const mark = markIn(check('files').output);
  const reason = 'Belongs to an invented person';
  put(
    'scripts/publish-exceptions.json',
    JSON.stringify([{ path: 'notes.md', problem, mark, reason }]),
  );

  const { code, output } = check('files');

  expect(code).toBe(0);
  expect(output).toContain(`allowed: notes.md ${problem}, because: ${reason}`);
});

it('with an exception nobody needs any more should ask to remove it', () => {
  const old = { path: 'notes.md', problem: 'has metadata', mark: 'abc', reason: 'Was needed once' };
  put('notes.md', 'clean');
  put('scripts/publish-exceptions.json', JSON.stringify([old]));

  expect(check('files').output).toContain('notes.md no longer needs its exception');
  expect(check('staged').code).toBe(0);
});

it('with an exception for something in the history should pass there and leave the files alone', () => {
  commit('notes.md', person);
  commit('notes.md', 'clean', person);
  const found = check('history').output.matchAll(
    /^ {2}(.*?)(?::\d+)? (looks|does)(.*) \(mark (\w+)\)$/gm,
  );
  const exceptions = [...found].map(([, path = '', verb = '', rest = '', mark = '']) => ({
    ...{ path, problem: `${verb}${rest}`, mark, reason: 'Belongs to an invented person' },
  }));
  git(['rm', '--quiet', 'notes.md']);
  git(['commit', '--quiet', '--message', 'fix: remove it']);
  put('scripts/publish-exceptions.json', JSON.stringify(exceptions));

  expect(exceptions).toHaveLength(2);
  expect([check('history').code, check('files').code]).toEqual([0, 0]);
});

/** Everything the hooks need, as somebody gets it with the project. */
function installHooks(mode: number): void {
  cpSync(hooks, join(folder, '.githooks'), { recursive: true });
  const isNeeded = (path: string) => !path.endsWith('.test.ts');
  cpSync(import.meta.dirname, join(folder, 'scripts'), { recursive: true, filter: isNeeded });
  for (const hook of ['pre-commit', 'pre-push']) chmodSync(join(folder, '.githooks', hook), mode);
}

const turnOn = () =>
  spawnSync(process.execPath, ['scripts/turn-on-hooks.ts'], {
    ...{ cwd: folder, encoding: 'utf8', env: environment(noreply) },
  });
const attempt = (...parameters: string[]) =>
  spawnSync('git', parameters, { cwd: folder, encoding: 'utf8', env: environment(noreply) });

it('with the hooks turned on should let git refuse the commit', () => {
  installHooks(0o755);
  expect(turnOn().status).toBe(0);
  put('notes.md', person);
  git(['add', '--all']);

  const { status, stderr } = attempt('commit', '--message', 'feat: add notes');

  expect(status).not.toBe(0);
  expect(stderr).toContain('notes.md:1 looks like a mail address');
  expect(attempt('rev-parse', '--verify', '--quiet', 'HEAD').status).toBe(1);
});

it('with the hooks turned on should let git refuse the push', () => {
  installHooks(0o755);
  turnOn();
  git(['init', '--quiet', '--bare', '.git/other-side']);
  put('notes.md', person);
  git(['add', '--all']);
  git(['commit', '--quiet', '--no-verify', '--message', 'feat: add notes']);

  const { status, stderr } = attempt('push', '.git/other-side', 'main');

  expect(status).not.toBe(0);
  expect(stderr).toContain('notes.md:1 looks like a mail address');
  expect(git(['--git-dir', '.git/other-side', 'for-each-ref'])).toBe('');
});

it('with the hooks turned on should let a clean commit and its push pass', () => {
  installHooks(0o755);
  turnOn();
  git(['init', '--quiet', '--bare', '.git/other-side']);
  git(['add', '--all']);

  const results = [
    attempt('commit', '--quiet', '--message', 'feat: start'),
    attempt('push', '--quiet', '.git/other-side', 'main'),
  ];

  expect(results.map(({ status }) => status)).toEqual([0, 0]);
});

it('with a contribution that is published already should let a new branch and a new tag pass', () => {
  installHooks(0o755);
  turnOn();
  git(['init', '--quiet', '--bare', '.git/other-side']);
  git(['add', '--all']);
  git(['commit', '--quiet', '--no-verify', '--message', 'feat: contribute'], person);
  git(['push', '--quiet', '--no-verify', '.git/other-side', 'main']);
  git(['switch', '--quiet', '--create', 'next']);
  put('clean.md', 'clean');
  git(['add', '--all']);
  git(['commit', '--quiet', '--message', 'feat: go on']);
  git(['tag', 'v1']);

  const results = [
    attempt('push', '--quiet', '.git/other-side', 'next'),
    attempt('push', '--quiet', '.git/other-side', 'v1'),
  ];

  expect(results.map(({ status }) => status)).toEqual([0, 0]);
});

it('with hooks that are not executable should not turn them on but name the command', () => {
  installHooks(0o644);

  const { status, stderr } = turnOn();

  expect(status).toBe(1);
  expect(stderr).toContain('chmod +x .githooks/pre-commit .githooks/pre-push');
  expect(attempt('config', '--get', 'core.hooksPath').status).toBe(1);
});

it('with hooks that are not executable should tell so in the gate and refuse them in a commit', () => {
  installHooks(0o644);
  git(['add', '--all']);

  const [gate, next] = [check('files'), check('staged')];

  expect(gate.code).toBe(0);
  expect(gate.output).toContain('note: .githooks/pre-push is not executable');
  expect(next.code).toBe(1);
  expect(next.output).toContain('.githooks/pre-push is not executable, so git ignores it');
});
