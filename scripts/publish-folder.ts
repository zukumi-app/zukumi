import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const script = join(import.meta.dirname, 'check-publish.ts');

export const hooks = join(import.meta.dirname, '../.githooks');

// Put together at runtime and invented, so that this file does not look like a leak itself.
export const person = ['ada.lovelace', 'engine-works.org'].join('@');

export const noreply = '1+ada@users.noreply.github.com';

/** Every case has a folder of its own. */
export const place = { folder: '' };

/** Nothing from the machine or from a hook that runs these tests may decide what happens here. */
export const environment = (mail: string): NodeJS.ProcessEnv => ({
  PATH: process.env['PATH'],
  HOME: place.folder,
  GIT_CONFIG_NOSYSTEM: '1',
  ...{ GIT_AUTHOR_NAME: 'ada', GIT_AUTHOR_EMAIL: mail },
  ...{ GIT_COMMITTER_NAME: 'ada', GIT_COMMITTER_EMAIL: mail },
});

export function git(parameters: readonly string[], mail = noreply): string {
  return execFileSync('git', parameters, {
    ...{ cwd: place.folder, encoding: 'utf8', env: environment(mail) },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function put(path: string, content: string): void {
  mkdirSync(dirname(join(place.folder, path)), { recursive: true });
  writeFileSync(join(place.folder, path), content);
}

export function commit(path: string, content: string, mail = noreply): string {
  put(path, content);
  git(['add', '--all']);
  git(['commit', '--quiet', '--message', 'feat: change something'], mail);
  return git(['rev-parse', 'HEAD']);
}

export function check(
  mode: string,
  { input = '', mail = noreply } = {},
): { code: number | null; output: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, mode, 'origin'], {
    ...{ cwd: place.folder, encoding: 'utf8', input, env: environment(mail) },
  });
  return { code: status, output: stdout + stderr };
}

export function prepareFolder(): () => void {
  place.folder = mkdtempSync(join(tmpdir(), 'publish-'));
  git(['init', '--quiet', '--initial-branch', 'main']);
  put('scripts/publish-exceptions.json', '[]');
  put('.gitignore', '.env\n.private-words\n.gitconfig\n');
  put('.private-words', 'Quandelbirne\n');
  return () => {
    rmSync(place.folder, { recursive: true });
  };
}

export const nothing = '0'.repeat(40);

/** What git tells the hook: what is sent, and what the other side has. */
export const pushed = (object: string, { name = 'main', there = nothing } = {}): string =>
  `refs/heads/${name} ${object} refs/heads/${name} ${there}\n`;

export const foreignKey = 'is signed with another key than the one of this repository';

/** Makes a pair of keys that only lives as long as the test. */
export function createKey(name: string): string {
  const path = join(place.folder, '.git', name);
  const parameters = ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', path];
  execFileSync('ssh-keygen', parameters, { stdio: 'ignore' });
  return path;
}

export function signWith(key: string, scope: '--local' | '--global'): void {
  git(['config', scope, 'user.signingKey', key]);
  git(['config', scope, 'gpg.format', 'ssh']);
  git(['config', scope, 'commit.gpgSign', 'true']);
}

/** Puts a commit in place that git itself would not write. */
export function rewrite(change: (content: string) => string): void {
  const content = change(git(['cat-file', 'commit', 'HEAD']));
  const id = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
    ...{ cwd: place.folder, encoding: 'utf8', input: `${content}\n`, env: environment(noreply) },
  }).trim();
  git(['update-ref', 'refs/heads/main', id]);
}

export function markIn(output: string): string {
  return /mark (\w+)/.exec(output)?.[1] ?? '';
}

/** Everything the hooks need, as somebody gets it with the project. */
export function installHooks(mode: number): void {
  cpSync(hooks, join(place.folder, '.githooks'), { recursive: true });
  // Neither the tests nor this file, which names the words that must not appear.
  const isNeeded = (path: string) => !/(?:\.test|publish-folder)\.ts$/.test(path);
  cpSync(import.meta.dirname, join(place.folder, 'scripts'), { recursive: true, filter: isNeeded });
  for (const hook of ['pre-commit', 'pre-push'])
    chmodSync(join(place.folder, '.githooks', hook), mode);
}

export const turnOn = (): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ['scripts/turn-on-hooks.ts'], {
    ...{ cwd: place.folder, encoding: 'utf8', env: environment(noreply) },
  });

export const attempt = (...parameters: string[]): SpawnSyncReturns<string> =>
  spawnSync('git', parameters, { cwd: place.folder, encoding: 'utf8', env: environment(noreply) });
