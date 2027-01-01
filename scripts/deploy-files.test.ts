import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const local = read('docker-compose.yml');
const server = read('deploy/compose.yml');
const https = read('deploy/caddy.yml');
const script = read('deploy/zukumi');

/** The lines of one service, without comments. */
function serviceIn(stack: string, name: string): string {
  const [, rest = ''] = stack.split(new RegExp(`^  ${name}:.*\n`, 'm'));
  return (rest.split(/^ {0,2}\w/m)[0] ?? '').replaceAll(/^ *#.*\n/gm, '');
}

const imageOf = (stack: string, name: string) => /image: (\S+)/.exec(serviceIn(stack, name))?.[1];

it('B9: with the container for pictures should give it neither a network nor anything secret', () => {
  const pictures = serviceIn(local, 'pictures');

  expect(pictures).toContain('network_mode: none');
  expect(pictures).not.toMatch(/environment|credentials|secrets|media-data/);
  expect(serviceIn(server, 'pictures')).not.toMatch(/network|environment|volumes|secrets/);
});

it('B9: with the servers should have pictures encoded in that container', () => {
  expect(serviceIn(local, 'server')).toContain('PICTURE_SOCKET: /picture-socket/socket');
});

it('with a dump made by another version than the database should fail', () => {
  expect(imageOf(server, 'dump')).toBeDefined();
  expect(imageOf(server, 'dump')).toBe(imageOf(local, 'postgres'));
});

it('with a dump should leave out sessions, the secrets that belong to them and mail', () => {
  const excluded = [...serviceIn(server, 'dump').matchAll(/--exclude-table-data=(\w+)/g)];

  expect(excluded.map(([, table]) => table)).toEqual([
    'session',
    'provider_grant',
    'sign_in_attempt',
    'outgoing_mail',
    'sent_mail',
  ]);
});

it('with a server from before there was mail should ask for no file it does not have', () => {
  const known = new Set([
    'alarm-url',
    'backup-public-key.pem',
    'heartbeat-url',
    'oidc-client-secret',
  ]);

  const asked = [...server.matchAll(/file: \.\/deploy\/secrets\/([\w.-]+)/g)];

  expect(new Set(asked.map(([, name]) => name))).toEqual(known);
});

/** Runs what the container with the dumps does, but only once. */
function dumpOnce(...files: readonly string[]) {
  const place = mkdtempSync(join(tmpdir(), 'zukumi-dump-'));
  onTestFinished(() => {
    rmSync(place, { recursive: true });
  });
  writeFileSync(join(place, 'pg_dump'), '#!/bin/sh\necho boards >database.part\n');
  chmodSync(join(place, 'pg_dump'), 0o755);
  for (const name of files) writeFileSync(join(place, name), '');
  const [, block = ''] = serviceIn(server, 'dump').split('- |\n');
  const [loop = ''] = block.split(/^ {4}\w/m);
  const once = loop
    .replaceAll('$$', '$')
    .replaceAll('/backup-exchange', place)
    .replace('sleep 2', 'exit 0');

  const { status } = spawnSync('/bin/sh', ['-uc', once], {
    env: { PATH: `${place}${delimiter}${process.env['PATH'] ?? ''}` },
  });
  return { status, place };
}

it('with something left from a recovery should delete it, because it is not encrypted', () => {
  const { place } = dumpOnce('database', 'database.part', 'settings-key', 'settings-key.part');

  expect(readdirSync(place)).toEqual(['pg_dump']);
});

it('with a dump nobody has fetched yet should keep it', () => {
  const { place } = dumpOnce('database', 'dump.done');

  expect(existsSync(join(place, 'database'))).toBe(true);
});

it('with a request from before its start should still answer it', () => {
  const { status, place } = dumpOnce('dump.request');

  expect(status).toBe(0);
  expect(readFileSync(join(place, 'database'), 'utf8')).toBe('boards\n');
  expect(existsSync(join(place, 'dump.done'))).toBe(true);
  expect(existsSync(join(place, 'dump.request'))).toBe(false);
});

it('with volumes for backups and the watch should let their processes write there', () => {
  const [, names = ''] = server.split(/^volumes:\n/m);
  const volumes = [...names.matchAll(/^ {2}([\w-]+):/gm)].map(([, name]) => name);

  const owned = [...read('Dockerfile').matchAll(/--chown=nonroot:nonroot \/([\w-]+) /g)];

  expect(volumes).toEqual(['backup-exchange', 'status']);
  expect(owned.map(([, name]) => name)).toEqual(expect.arrayContaining(volumes));
});

it('with an update that has not ended should let the backups and the watch see it, and change nothing', () => {
  const mounts = server.match(/^.*- .*unfinished-update.*$/gm);

  expect(mounts).toEqual([
    '      - ./deploy/unfinished-update:/backups/.update:ro',
    '      - ./deploy/unfinished-update:/unfinished-update:ro',
  ]);
  expect(serviceIn(server, 'backup')).toContain(mounts?.[0]);
  expect(serviceIn(server, 'watch')).toContain(mounts?.[1]);
});

it('with a web server of its own should open nothing to others', () => {
  const published = [...server.matchAll(/ports: (.*)/g)].map(([, ports]) => ports);

  expect(published).toEqual([expect.stringMatching(/^!override \['127\.0\.0\.1:[^',]*:7442'\]$/)]);
});

it('with HTTPS from Zukumi should open nothing but HTTP and HTTPS', () => {
  const published = [...https.matchAll(/ports: (.*)/g)].map(([, ports]) => ports);

  expect(published).toEqual(["['80:80', '443:443']"]);
  expect(read('deploy/caddy.cfg')).toContain('reverse_proxy entry:7442');
});

it('with everything that creates or serves data should run for real people', () => {
  const others = ['server', 'setup', 'settle'].filter(
    (name) => !serviceIn(server, name).includes('ZUKUMI_ENV: production'),
  );

  expect(others).toEqual([]);
});

it('with everything that keeps running should start again with the machine', () => {
  const services = ['entry', 'server', 'pictures', 'keeper', 'postgres', 'valkey'];

  const forgotten = services.filter(
    (name) => !serviceIn(server, name).includes('restart: unless-stopped'),
  );

  expect(forgotten).toEqual([]);
  expect(server).toMatch(/x-hardened: &hardened[\s\S]*?restart: unless-stopped/);
  expect(serviceIn(https, 'web')).toContain('restart: unless-stopped');
});

it('with a rehearsal should open nothing of its own and ask for a port', () => {
  const rehearsal = read('deploy/rehearsal.yml');

  expect(rehearsal).not.toContain('ports:');
  expect(rehearsal).toMatch(/http:\/\/127\.0\.0\.1:\$\{ZUKUMI_PORT:\?/);
});

it.each(['zukumi', 'zukumi-vorschau', 'other', 'zukumi-rehearsalx', 'zukumi-020/../zukumi'])(
  'with a rehearsal under the name %s should refuse before it touches anything',
  (name) => {
    const { status, stderr } = spawnSync(
      process.execPath,
      [new URL('rehearse-recovery.ts', import.meta.url).pathname],
      { encoding: 'utf8', env: { PATH: '', COMPOSE_PROJECT_NAME: name } },
    );

    expect(status).toBe(1);
    expect(stderr).toContain('The name of the project has to begin with');
  },
);

it('with every image of a server should name its exact content', () => {
  const images = [...`${server}${https}`.matchAll(/image: (?!\$)(\S+)/g)].map(([, image]) => image);

  expect(images).toHaveLength(2);
  expect(images.filter((image) => !/@sha256:[\da-f]{64}$/.test(image ?? ''))).toEqual([]);
});

it('with the private key should never give it to a service that keeps running', () => {
  const withKey = ['dump', 'backup', 'watch'].filter((name) =>
    serviceIn(server, name).includes('private-key'),
  );

  expect(withKey).toEqual([]);
  expect(serviceIn(server, 'recovery')).toContain('profiles: [recovery]');
});

it('with the script should be able to do everything its help promises', () => {
  const help = execFileSync('bash', [new URL('../deploy/zukumi', import.meta.url).pathname], {
    encoding: 'utf8',
  });
  const promised = [...help.matchAll(/^ {2}([a-z-]+)/gm)].map(([, name = '']) => name);

  expect(promised.length).toBeGreaterThan(10);
  expect(promised.filter((name) => !new RegExp(`\\b${name}\\b.*\\)`).test(script))).toEqual([]);
});
