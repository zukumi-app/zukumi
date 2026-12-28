import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  script,
  person,
  noreply,
  place,
  environment,
  git,
  put,
  commit,
  check,
  prepareFolder,
  nothing,
  pushed,
} from './publish-folder.ts';

// Each case starts git and the check several times, which takes long on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

beforeEach(prepareFolder);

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
    rmSync(join(place.folder, '.git/objects'), { recursive: true });

    expect(check(mode).code).toBe(1);
  },
);

it('with only a part of the history should stop instead of judging the rest', () => {
  commit('a.md', 'a', person);
  commit('b.md', 'b');
  git(['clone', '--quiet', '--depth', '1', `file://${place.folder}`, 'part']);
  put('part/.private-words', 'Quandelbirne\n');

  const { status, stderr } = spawnSync(process.execPath, [script, 'history'], {
    ...{ cwd: join(place.folder, 'part'), encoding: 'utf8', env: environment(noreply) },
  });

  expect(status).toBe(1);
  expect(stderr).toContain('Only a part of the history is here');
});
