import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  person,
  place,
  git,
  put,
  commit,
  check,
  prepareFolder,
  pushed,
  markIn,
} from './publish-folder.ts';

// Each case starts git and the check several times, which takes long on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

beforeEach(prepareFolder);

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

it('with a local list should find its words in files and names of branches', () => {
  const last = commit('notes.md', 'by Quandelbirne');

  const { output } = check('push', { input: pushed(last, { name: 'quandelbirne' }) });

  expect(output).toContain('notes.md:1 contains a word of the local list');
  expect(output).toContain('refs/heads/quandelbirne:1 contains a word of the local list');
});

it('with a local list that git would publish should stop', () => {
  put('.gitignore', '');

  const { code, output } = check('files');

  expect(code).toBe(1);
  expect(output).toContain('Git would publish');
});

it.each([
  [
    'no local list',
    () => {
      rmSync(join(place.folder, '.private-words'));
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
  rmSync(join(place.folder, '.private-words'));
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
