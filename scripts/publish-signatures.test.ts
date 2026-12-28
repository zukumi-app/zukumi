import { rmSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  git,
  put,
  commit,
  check,
  prepareFolder,
  pushed,
  foreignKey,
  createKey,
  signWith,
  rewrite,
} from './publish-folder.ts';

// Each case starts git and the check several times, which takes long on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

beforeEach(prepareFolder);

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
