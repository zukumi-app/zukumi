import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

// Each case starts dozens of processes, which takes long on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let root: string;

const answers = {
  ZUKUMI_DOMAIN: 'board.example.org',
  ZUKUMI_PROXY: 'own',
  OIDC_ISSUER: 'https://id.example.org/realms/club',
  OIDC_CLIENT_ID: 'zukumi',
  OIDC_CLIENT_SECRET: 'quince jelly',
  FIRST_OWNER_EMAIL: 'mira@example.org',
};

function addTool(name: string, lines: string): void {
  writeFileSync(join(root, 'tools', name), `#!/bin/bash\n${lines}\n`);
  chmodSync(join(root, 'tools', name), 0o755);
}

/** Stand-ins for Docker and for what only root on Linux can do. */
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'zukumi-install-'));
  mkdirSync(join(root, 'deploy'));
  mkdirSync(join(root, 'tools'));
  copyFileSync(new URL('../deploy/zukumi', import.meta.url), join(root, 'deploy', 'zukumi'));
  addTool('id', 'echo 0');
  addTool('getent', 'exit 0');
  addTool('flock', 'exit 0');
  addTool('docker', `echo "$*" >>'${root}/calls'; [ "$2" != version ] || echo 2.40.0`);
  addTool(
    'install',
    'n=$#; while [ $n -gt 0 ]; do case "$1" in -o | -g) shift 2; n=$((n - 2)) ;; *) set -- "$@" "$1"; shift; n=$((n - 1)) ;; esac; done; exec /usr/bin/install "$@"',
  );
  return () => {
    rmSync(root, { recursive: true });
  };
});

function run(command: string, variables: Readonly<Record<string, string>> = {}, input = '') {
  const { status, stdout, stderr } = spawnSync('bash', [join(root, 'deploy', 'zukumi'), command], {
    encoding: 'utf8',
    input,
    env: {
      PATH: [join(root, 'tools'), process.env['PATH'] ?? ''].join(delimiter),
      ...variables,
    },
  });
  return { status, output: `${stdout}${stderr}` };
}

const install = (changes: Readonly<Record<string, string>> = {}) =>
  run('install', { ...answers, ZUKUMI_BACKUPS: join(root, 'backups'), ...changes });

const settings = () => readFileSync(join(root, 'deploy', 'settings.env'), 'utf8');
const calls = () => readFileSync(join(root, 'calls'), 'utf8');

it('with a web server of its own should start without another one and say what is left to do', () => {
  const { status, output } = install();

  expect(status).toBe(0);
  expect(settings()).toContain('ZUKUMI_WEB_HOST=board.example.org\n');
  expect(calls()).toMatch(/deploy\/compose\.yml up --detach/);
  expect(output).toContain('First let your web server pass this address on');
});

it('with HTTPS from Zukumi should start its web server as well', () => {
  install({ ZUKUMI_PROXY: 'caddy' });

  expect(settings()).toContain('ZUKUMI_WEB_HOST=web\n');
  expect(calls()).toMatch(/--file deploy\/caddy\.yml up --detach/);
});

it('with the secret of the sign-in service should keep it out of settings, calls and output', () => {
  const { output } = install();

  const stored = readFileSync(join(root, 'deploy', 'secrets', 'oidc-client-secret'), 'utf8');
  expect(stored).toBe('quince jelly');
  expect(settings()).toContain('OIDC_CLIENT_SECRET_FILE=/run/secrets/oidc-client-secret\n');
  expect(`${output}${settings()}${calls()}`).not.toContain('quince');
});

it.each([
  ['an address with https', { ZUKUMI_DOMAIN: 'https://board.example.org' }, 'the address must'],
  ['an unknown way to HTTPS', { ZUKUMI_PROXY: 'nginx' }, 'please type caddy or own'],
  ['no sign-in service', { OIDC_ISSUER: '' }, 'must start with https://'],
  ['no first owner', { FIRST_OWNER_EMAIL: '' }, 'nobody could sign in'],
  ['a setting with a command', { OIDC_CLIENT_ID: '$(id)' }, 'OIDC_CLIENT_ID contains'],
])('with %s should stop before anything starts', (...[, changes, reason]) => {
  const { status, output } = install(changes);

  expect(status).toBe(1);
  expect(output).toContain(reason);
  expect(existsSync(join(root, 'deploy', 'settings.env'))).toBe(false);
});

it('with a public key left alone by an earlier attempt should warn that backups may be unreadable', () => {
  mkdirSync(join(root, 'deploy', 'secrets'));
  writeFileSync(join(root, 'deploy', 'secrets', 'backup-public-key.pem'), 'half of a key');
  writeFileSync(join(root, 'deploy', 'secrets', 'backup-private-key.pem'), '');

  const { status, output } = install();

  expect(status).toBe(0);
  expect(output).toContain('no private key next to it');
  // The backups go on with the key they have read at their start.
  expect(output).toMatch(/sudo deploy\/zukumi stop[\s\S]*delete[\s\S]*install again/);
});

it('with backups that run already should let them begin again with the key that is there now', () => {
  install();

  expect(calls()).toMatch(/ stop backup\n(?:.*\n)*.* up --detach/);
});

it('with a new pair of keys should not warn about it', () => {
  expect(install().output).not.toContain('no private key next to it');
});

it('with a directory for secrets there already should close it to everybody else', () => {
  mkdirSync(join(root, 'deploy', 'secrets'), { mode: 0o755 });
  const makeDirectory = readFileSync(join(root, 'tools', 'install'), 'utf8')
    .split('\n')
    .slice(1);
  addTool('install', [`echo "install $*" >>'${root}/calls'`, ...makeDirectory].join('\n'));

  const { status } = install();

  expect(status).toBe(0);
  expect(statSync(join(root, 'deploy', 'secrets')).mode & 0o777).toBe(0o700);
  expect(calls()).toMatch(/^install -d -m 0700 -o 65532 -g 65532 deploy\/secrets$/m);
});

it('with an installation there already should leave it alone', () => {
  install();

  const { status, output } = install({ ZUKUMI_DOMAIN: 'other.example.org' });

  expect(status).toBe(1);
  expect(output).toContain('installed already');
  expect(settings()).toContain('board.example.org');
});

const jonas = '0b5f7c1e-3a52-4c55-9d55-6f1f6f0c2a11';

/** An installation in which one person has signed in, or that has an owner already. */
function installed(
  list = `echo '${jonas}  member  2027-01-31  no verified address  "Jonas"'`,
): void {
  writeFileSync(join(root, 'deploy', 'settings.env'), '');
  addTool('docker', `echo "$*" >>'${root}/calls'; case "$*" in *owner.js) ${list} ;; esac`);
}

it('with nobody owning the installation should ask before it makes somebody the owner', () => {
  installed();

  const { status, output } = run('owner', {}, `${jonas}\nyes\n`);

  expect(status).toBe(0);
  expect(output).toContain('Jonas');
  expect(calls()).toMatch(new RegExp(`setup apps/server/dist/owner\\.js ${jonas}\n$`));
});

it.each([
  ['no as the answer', `${jonas}\nno\n`, 'nothing was changed'],
  ['somebody who is not in the list', `${jonas.replace('0', '1')}\nyes\n`, 'nobody in the list'],
  ['something else than an id', '.*\nyes\n', 'not the first word'],
])('with %s should make nobody the owner', (_case, input, reason) => {
  installed();

  const { status, output } = run('owner', {}, input);

  expect(status).toBe(1);
  expect(output).toContain(reason);
  expect(calls()).not.toContain('owner.js ');
});

it.each([
  ['an owner there already', 'exit 1', 'there is an owner already'],
  ['nobody signed in yet', 'true', 'nobody has signed in yet'],
])('with %s should ask nothing', (_case, list, reason) => {
  installed(list);

  const { status, output } = run('owner');

  expect(status).toBe(1);
  expect(output).toContain(reason);
});

it('with somebody other than root should not name an owner', () => {
  installed();
  addTool('id', 'echo 1000');

  const { status, output } = run('owner');

  expect(status).toBe(1);
  expect(output).toContain('sudo');
  expect(existsSync(join(root, 'calls'))).toBe(false);
});
