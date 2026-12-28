import { beforeEach, expect, it, vi } from 'vitest';
import {
  person,
  git,
  put,
  check,
  prepareFolder,
  installHooks,
  turnOn,
  attempt,
} from './publish-folder.ts';

// Each case starts git and the check several times, which takes long on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

beforeEach(prepareFolder);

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
