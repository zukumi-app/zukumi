import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * Installs Zukumi like on a server, loses data and brings it back, with the script an operator uses.
 * Prints a record. Needs Docker. Everything stays there afterwards, under the project name printed at
 * the start.
 */
const project = process.env['COMPOSE_PROJECT_NAME'] ?? 'zukumi-rehearsal';
// It stops servers and deletes pictures, so it must never meet an installation somebody uses.
if (!/^zukumi-(?:rehearsal|020)(?:-[a-z0-9-]+)?$/.test(project)) {
  throw new Error('The name of the project has to begin with zukumi-rehearsal or zukumi-020');
}
const port = process.env['ZUKUMI_PORT'] ?? '7482';
const address = `http://127.0.0.1:${port}`;
const repository = fileURLToPath(new URL('..', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'zukumi-rehearsal-'));
const copy = join(root, 'zukumi');
const backups = join(root, 'backups');
const tools = join(root, 'tools');
const startedAt = performance.now();

const docker = (...words: readonly string[]): string =>
  execFileSync('docker', words, { encoding: 'utf8' }).trim();

for (const kind of ['container', 'volume']) {
  const label = `label=com.docker.compose.project=${project}`;
  const all = kind === 'container' ? ['--all'] : [];
  if (docker(kind, 'ls', ...all, '--quiet', '--filter', label) !== '') {
    throw new Error(`There is a ${kind} of ${project} already. Choose another name`);
  }
}

function note(text: string): void {
  const seconds = Math.round((performance.now() - startedAt) / 1000);
  process.stdout.write(`[${String(seconds).padStart(4)} s] ${text}\n`);
}

function check(what: string, isTrue: boolean): void {
  note(`${isTrue ? 'ok    ' : 'FAILED'} ${what}`);
  if (!isTrue) process.exitCode = 1;
}

/** Stand-ins for what only root on Linux can do. */
function addTool(name: string, script: string): void {
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, name), `#!/bin/bash\n${script}\n`);
  chmodSync(join(tools, name), 0o755);
}
addTool('id', 'echo 0');
addTool('getent', 'exit 0');
addTool(
  'install',
  'n=$#; while [ $n -gt 0 ]; do case "$1" in -o | -g) shift 2; n=$((n - 2)) ;; *) set -- "$@" "$1"; shift; n=$((n - 1)) ;; esac; done; exec /usr/bin/install "$@"',
);
addTool('mktemp', `exec /usr/bin/mktemp "\${@/#\\/dev\\/shm/${root}}"`);
addTool('flock', 'exit 0');

function run(words: readonly string[]) {
  return spawnSync(join(copy, 'deploy/zukumi'), words, {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${tools}${delimiter}${process.env['PATH'] ?? ''}`,
      COMPOSE_PROJECT_NAME: project,
      ZUKUMI_EXTRA_FILE: 'deploy/rehearsal.yml',
      ZUKUMI_PORT: port,
      ...{ ZUKUMI_DOMAIN: 'localhost', ZUKUMI_PROXY: 'own', ZUKUMI_BACKUPS: backups },
      ...{ OIDC_ISSUER: '', OIDC_CLIENT_ID: '', OIDC_CLIENT_SECRET: '', FIRST_OWNER_EMAIL: '' },
    },
    input: 'yes\nyes\n',
    stdio: ['pipe', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

const zukumiMayFail = (...words: readonly string[]): string => run(words).stdout;

function zukumi(...words: readonly string[]): string {
  const { status, stdout } = run(words);
  if (status !== 0) throw new Error(`${words.join(' ')} has failed:\n${stdout}`);
  return stdout;
}

function query(database: string, statement: string): string {
  const names = ['--username=zukumi', `--dbname=${database}`];
  const inside = ['psql', ...names, '--tuples-only', '--no-align', '--command', statement];
  return docker('exec', `${project}-postgres-1`, ...inside);
}

/** Rows by table. */
function countRows(database: string): Map<string, number> {
  const lines = query(
    database,
    `select table_name || '=' || (xpath('/row/n/text()', query_to_xml(
       format('select count(*) as n from %I', table_name), false, true, '')))[1]::text
     from information_schema.tables where table_schema = 'public' order by table_name`,
  ).split('\n');
  return new Map(
    lines.map((line) => {
      const [table = '', rows = ''] = line.split('=');
      return [table, Number(rows)];
    }),
  );
}

const image =
  'postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8';

/** Finds the pictures in the volume of this rehearsal. */
function findPictures(...then: readonly string[]): string[] {
  const place = ['--volume', `${project}_media-data:/pictures`, '--entrypoint', 'find'];
  const options = ['run', '--rm', '--pull', 'never', '--network', 'none', ...place];
  return docker(...options, image, '/pictures', '-type', 'f', ...then)
    .split('\n')
    .filter((line) => line !== '');
}

function noteRows(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): void {
  const total = (rows: ReadonlyMap<string, number>) =>
    [...rows.values()].reduce((sum, count) => sum + count, 0);
  note(
    `Rows in ${String(before.size)} tables: ${String(total(before))} at the backup, ${String(total(after))} now`,
  );
  for (const [table, count] of before) {
    const now = after.get(table) ?? 0;
    if (now !== count) note(`       ${table}: ${String(count)} -> ${String(now)}`);
  }
}

/** A text somewhere inside of an answer. */
function textAt(answer: unknown, ...path: readonly string[]): string {
  const found = path.reduce<unknown>(
    (part, name) =>
      typeof part === 'object' && part !== null ? new Map(Object.entries(part)).get(name) : null,
    answer,
  );
  if (typeof found !== 'string') throw new Error(`The answer lacks ${path.join('.')}`);
  return found;
}

class Person {
  private cookie = '';

  static async signIn(person: string): Promise<Person> {
    const client = new Person();
    await client.ask('POST', '/auth/demo', { person });
    return client;
  }

  async ask(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }> {
    const isPicture = Buffer.isBuffer(body);
    const response = await fetch(new URL(path, address), {
      method,
      headers: {
        origin: address,
        // The entry closes idle connections while a step of the script takes long.
        connection: 'close',
        cookie: this.cookie,
        'idempotency-key': randomUUID(),
        ...(body !== undefined && { 'content-type': isPicture ? 'image/png' : 'application/json' }),
      },
      ...(body !== undefined && { body: isPicture ? new Uint8Array(body) : JSON.stringify(body) }),
    });
    const [cookie] = response.headers.getSetCookie();
    if (cookie !== undefined) this.cookie = cookie.split(';', 1)[0] ?? '';
    const text = await response.text();
    const isJson = response.headers.get('content-type')?.includes('json') === true;
    const answer: unknown = isJson ? JSON.parse(text) : text;
    return { status: response.status, body: answer };
  }

  async createBoard(name: string, place: unknown = { type: 'personal' }): Promise<string> {
    const { body } = await this.ask('POST', '/api/boards', { name, language: 'en', place });
    return textAt(body, 'id');
  }
}

/** One red point. */
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

note(`Project ${project}, files in ${root}`);
const left = new Set(['node_modules', '.git', 'dist', '.nuxt', '.output', '.data']);
cpSync(repository, copy, {
  recursive: true,
  filter: (path) => !left.has(path.split('/').at(-1) ?? '') && !/\/\.env[^/]*$/.test(path),
});
// The script builds from a commit.
for (const words of [
  ['init', '--quiet'],
  ['add', '.'],
  ['commit', '--quiet', '--message', 'Rehearsal'],
]) {
  const author = ['-c', 'user.name=Rehearsal', '-c', 'user.email=rehearsal@example.org'];
  execFileSync('git', [...author, '-c', 'commit.gpgsign=false', ...words], {
    cwd: copy,
  });
}
zukumi('install');
note('Installed');

const aylin = await Person.signIn('aylin');
const jonas = await Person.signIn('jonas');
const { body: me } = await jonas.ask('GET', '/api/me');
const jonasId = textAt(me, 'person', 'id');
const [kept, erased] = [await aylin.createBoard('Kept'), await aylin.createBoard('Erased')];
const pictureId = randomUUID();
const uploaded = await aylin.ask('PUT', `/api/boards/${kept}/media/${pictureId}`, picture);
check('a picture goes through the container without a network', uploaded.status === 201);
await aylin.ask('PUT', `/api/boards/${kept}/access/${jonasId}`, { right: 'edit' });
check('Jonas has access', (await jonas.ask('GET', `/api/boards/${kept}`)).status === 200);
const emil = await Person.signIn('emil');
const { body: emilHimself } = await emil.ask('GET', '/api/me');
const emilId = textAt(emilHimself, 'person', 'id');
const { body: made } = await aylin.ask('POST', '/api/teams', {
  ...{ name: 'Rehearsal', color: 'ocean', sign: 'leaf' },
});
const team = textAt(made, 'id');
await aylin.ask('PUT', `/api/teams/${team}/members/${emilId}`, { role: 'member' });
const ofTeam = await aylin.createBoard('Team', { type: 'team', team, project: null });
check('Emil has access', (await emil.ask('GET', `/api/boards/${ofTeam}`)).status === 200);

// Nothing sends mail here, so this stands in for one that waits, one that was sent and a confirmed address.
const mailed = await aylin.createBoard('Mailed');
await aylin.ask('POST', `/api/boards/${mailed}/invitations`, { person: emilId, right: 'view' });
query(
  'zukumi',
  `insert into outgoing_mail (id, notification_id, created_at, next_attempt_at)
     select gen_random_uuid(), id, now(), now() from notification where board_id = '${mailed}';
   insert into sent_mail (mail_id, person_id, board_id, sent_at)
     values (gen_random_uuid(), '${emilId}', '${mailed}', now());
   update account set email_confirmed_at = now()`,
);
const mailTables = ['outgoing_mail', 'sent_mail'];
const rowsAtBackup = countRows('zukumi');
check(
  'there are mails at the backup',
  mailTables.every((table) => rowsAtBackup.get(table) === 1),
);
const picturesAtBackup = findPictures();
zukumi('backup');
const listed: unknown = JSON.parse(zukumi('backups'));
const names =
  typeof listed === 'object' && listed !== null && 'backups' in listed && listed.backups;
const set: unknown = Array.isArray(names) ? names.at(-1) : null;
if (typeof set !== 'string') throw new Error('There is no backup');
note(`Backup ${set}`);

await aylin.ask('DELETE', `/api/boards/${kept}/access/${jonasId}`);
await aylin.ask('PUT', `/api/boards/${ofTeam}/access/${emilId}`, { right: 'none' });
await aylin.ask('POST', `/api/boards/${erased}/trash`);
const { body: trash } = await aylin.ask('GET', '/api/trash');
const trashedAt = textAt(trash, 'items', '0', 'trashedAt');
await aylin.ask('POST', `/api/boards/${erased}/erase`, { name: 'Erased', trashedAt });
const late = await aylin.createBoard('Late');
await pause(5000);
findPictures('-delete');
check('all pictures are lost', findPictures().length === 0);

const key = join(copy, 'deploy/secrets/backup-private-key.pem');
note(zukumi('check-backup', key, set).trim());
const recoveryBegan = performance.now();
const rowsLost = countRows('zukumi');
check(
  'and still at the recovery',
  mailTables.every((table) => rowsLost.get(table) === 1),
);
note(zukumi('restore', set, key).trim());
note(`Recovered in ${String(Math.round((performance.now() - recoveryBegan) / 1000))} s`);
const rowsNow = countRows('zukumi');
noteRows(rowsAtBackup, rowsNow);
check(
  'no mail comes back',
  mailTables.every((table) => rowsNow.get(table) === 0),
);
check(
  'nobody gets mail before signing in again',
  query('zukumi', 'select count(*) from account where email_confirmed_at is not null') === '0',
);
const pictures = [String(picturesAtBackup.length), String(findPictures().length)];
note(`Pictures: ${pictures.join(' at the backup, ')} now`);
check('no picture is missing', pictures[0] === pictures[1]);

const old = query(
  'postgres',
  "select datname from pg_database where datname like 'zukumi_before_%'",
);
const rowsBefore = countRows(old);
const secrets = ['session', 'provider_grant', 'sign_in_attempt', ...mailTables];
check(
  'the database from before has lost its sessions and mails',
  secrets.every((table) => rowsBefore.get(table) === 0),
);
check('and nothing else', rowsBefore.get('board') === rowsAtBackup.get('board'));

check('old sessions have ended', (await aylin.ask('GET', '/api/me')).status === 401);
const [again, other] = [await Person.signIn('aylin'), await Person.signIn('jonas')];
check('the board is back', (await again.ask('GET', `/api/boards/${kept}`)).status === 200);
const shown = await again.ask('GET', `/api/boards/${kept}/media/${pictureId}`);
check('its picture is back', shown.status === 200);
check('Jonas has no access', (await other.ask('GET', `/api/boards/${kept}`)).status === 404);
const banned = await Person.signIn('emil');
check(
  'Emil is still locked out',
  (await banned.ask('GET', `/api/boards/${ofTeam}`)).status === 404,
);
check('the erased board is gone', (await again.ask('GET', `/api/boards/${erased}`)).status === 404);
check('the late board is gone', (await again.ask('GET', `/api/boards/${late}`)).status === 404);

await pause(65_000);
// It fails here, because nobody ends HTTPS. The disk of this machine may be full as well, which says
// nothing about a recovery. Nothing else may be wrong.
const status = zukumiMayFail('status');
note(status.trim());
const problems = status
  .split('\n')
  .filter((line) => line.startsWith('  - ') && !line.includes('Little space is left on a disk'));
check(
  'the watch finds nothing but the missing HTTPS',
  problems.length === 1 && status.includes('page'),
);
