import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { encryptFile } from '../backup/encryption.ts';
import { makeBackup } from '../backup/make-backup.ts';
import { commands } from './commands.ts';

const board = randomUUID();
const picture = createHash('sha256').update('picture').digest('hex');
let root: string;
let environment: Record<string, string>;
let set: string;

function run(name: string, given = 'latest'): Promise<unknown> {
  const { [name]: command } = commands;
  if (command === undefined) throw new Error(`There is no command ${name}`);
  return command(environment, given);
}

/** What the script on the server sees, which only looks at how it ends. */
function runProgram(...words: string[]) {
  const program = join(import.meta.dirname, '..', 'recovery.ts');
  return spawnSync(process.execPath, [program, ...words], { env: environment, encoding: 'utf8' });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zukumi-recovery-'));
  const places = ['keys', 'backups', 'media', 'exchange'].map((name) => join(root, name));
  const [keys = '', backups = '', media = '', exchange = ''] = places;
  for (const place of places) await mkdir(place);
  environment = {
    BACKUP_PRIVATE_KEY_FILE: join(keys, 'backup-private-key.pem'),
    BACKUP_DIRECTORY: backups,
    MEDIA_DIRECTORY: media,
    EXCHANGE_DIRECTORY: exchange,
  };
  await run('create-key', keys);
  await mkdir(join(media, board));
  await writeFile(join(media, board, picture), 'picture');
  const dumpDatabase = async () => {
    await writeFile(join(root, 'dump'), 'all tables');
    return join(root, 'dump');
  };
  const publicKey = createPublicKey(await readFile(join(keys, 'backup-public-key.pem')));
  const settingsKeyPath = join(root, 'settings-key');
  await writeFile(settingsKeyPath, 'key for settings');
  const source = { dumpDatabase, mediaDirectory: media, settingsKeyPath };
  set = await makeBackup(source, backups, publicKey, new Date('2027-01-31T02:00:00Z'));
  return () => rm(root, { recursive: true });
});

it('with a key there already should never replace it', async () => {
  await expect(run('create-key', join(root, 'keys'))).rejects.toMatchObject({ code: 'EEXIST' });
});

it('with a disk that is full before the second half should not leave a public key alone', async () => {
  const keys = join(root, 'new-keys');
  await mkdir(keys);
  await mkdir(join(keys, 'backup-private-key.pem.part'));

  await expect(run('create-key', keys)).rejects.toThrow();

  expect(await readdir(keys)).not.toContain('backup-public-key.pem');
});

it('with only the private half there should add the public one that belongs to it', async () => {
  const keys = join(root, 'keys');
  const before = await readFile(join(keys, 'backup-public-key.pem'), 'utf8');
  await rm(join(keys, 'backup-public-key.pem'));

  await run('create-key', keys);

  expect(await readFile(join(keys, 'backup-public-key.pem'), 'utf8')).toBe(before);
  expect((await readdir(keys)).toSorted()).toEqual([
    'backup-private-key.pem',
    'backup-public-key.pem',
  ]);
});

it('with a second name of the private key left behind should delete it', async () => {
  const keys = join(root, 'keys');
  await rm(join(keys, 'backup-public-key.pem'));
  await link(join(keys, 'backup-private-key.pem'), join(keys, 'backup-private-key.pem.part'));

  await run('create-key', keys);

  expect(await readdir(keys)).not.toContain('backup-private-key.pem.part');
});

it('with a new key should let nobody else read it', async () => {
  const { mode } = await stat(join(root, 'keys', 'backup-private-key.pem'));

  expect(mode & 0o777).toBe(0o600);
});

it('with a sound backup should list and check it', async () => {
  expect(await run('list')).toEqual({ backups: [set] });
  expect(await run('check')).toEqual({ pictures: 1, lost: [] });
});

it('with everything lost should bring back what belongs together', async () => {
  await rm(join(root, 'media', board), { recursive: true });

  await run('unpack-database', set);
  const pictures = await run('unpack-pictures', set);

  expect(pictures).toEqual({ pictures: 1, lost: [] });
  expect(await readFile(join(root, 'exchange', 'database'), 'utf8')).toBe('all tables');
  expect(await readFile(join(root, 'exchange', 'settings-key'), 'utf8')).toBe('key for settings');
  expect(await readFile(join(root, 'media', board, picture), 'utf8')).toBe('picture');
});

it('with an answer to an earlier request there should not pass the database off as that one', async () => {
  await writeFile(join(root, 'exchange', 'dump.done'), '');

  await run('unpack-database', set);

  expect((await readdir(join(root, 'exchange'))).toSorted()).toEqual(['database', 'settings-key']);
});

it('with a damaged picture should name it and go on bringing back the others', async () => {
  await rm(join(root, 'media', board), { recursive: true });
  await writeFile(join(root, 'backups', 'pictures', board, picture), 'x'.repeat(100));

  const answer = await run('unpack-pictures');

  expect(answer).toEqual({ pictures: 1, lost: [`${board}/${picture}`] });
  expect(await readdir(join(root, 'media'))).toEqual([]);
});

it('with a disk that takes no more should stop instead of calling the picture lost', async () => {
  const large = Buffer.alloc(100_000);
  const name = `${board}/${createHash('sha256').update(large).digest('hex')}`;
  await writeFile(join(root, 'media', name), large);
  const publicKey = createPublicKey(await readFile(join(root, 'keys', 'backup-public-key.pem')));
  const dumpDatabase = async () => {
    await writeFile(join(root, 'dump'), 'all tables');
    return join(root, 'dump');
  };
  const source = {
    dumpDatabase,
    mediaDirectory: join(root, 'media'),
    settingsKeyPath: join(root, 'settings-key'),
  };
  await makeBackup(source, join(root, 'backups'), publicKey, new Date('2027-01-31T03:00:00Z'));
  await rm(join(root, 'media', name));
  const program = join(import.meta.dirname, '..', 'recovery.ts');

  // No file may grow beyond a few blocks.
  const { status, stdout, stderr } = spawnSync(
    'bash',
    ['-c', 'ulimit -f 8; exec "$@"', 'bash', process.execPath, program, 'unpack-pictures'],
    { env: environment, encoding: 'utf8' },
  );

  expect(status).toBe(1);
  expect(stdout).toBe('');
  expect(stderr).toContain('EFBIG');
});

it('with a picture on the server damaged should replace it with the one from the backup', async () => {
  await writeFile(join(root, 'media', board, picture), 'pic');

  const answer = await run('unpack-pictures');

  expect(answer).toEqual({ pictures: 1, lost: [] });
  expect(await readFile(join(root, 'media', board, picture), 'utf8')).toBe('picture');
});

/** As if the picture had been damaged on the server before it was saved. */
async function saveDamaged(): Promise<void> {
  const publicKey = createPublicKey(await readFile(join(root, 'keys', 'backup-public-key.pem')));
  const stored = join(root, 'backups', 'pictures', board, picture);
  await writeFile(join(root, 'damaged'), 'pic');
  await encryptFile(join(root, 'damaged'), stored, publicKey, `${board}/${picture}`);
}

it('with a picture damaged on the server and in the backup should name it and leave it alone', async () => {
  await writeFile(join(root, 'media', board, picture), 'pict');
  await saveDamaged();

  const answer = await run('unpack-pictures');

  expect(answer).toEqual({ pictures: 1, lost: [`${board}/${picture}`] });
  expect(await readdir(join(root, 'media', board))).toEqual([picture]);
  expect(await readFile(join(root, 'media', board, picture), 'utf8')).toBe('pict');
});

it.each([
  ['damaged', (path: string) => writeFile(path, 'x'.repeat(100))],
  ['missing', (path: string) => rm(path)],
  ['wrongly saved', () => saveDamaged()],
])('with a %s picture should end the check with an error and name it', async (_state, spoil) => {
  await spoil(join(root, 'backups', 'pictures', board, picture));

  const { status, stdout } = runProgram('check', 'latest');

  expect(status).toBe(1);
  expect(JSON.parse(stdout)).toEqual({ pictures: 1, lost: [`${board}/${picture}`] });
});

it('with every picture there should end the check without an error', () => {
  const { status, stdout } = runProgram('check', 'latest');

  expect(status).toBe(0);
  expect(JSON.parse(stdout)).toEqual({ pictures: 1, lost: [] });
});

it.each(['database', 'settings-key'])(
  'with another %s than the one saved should refuse it',
  async (name) => {
    await writeFile(join(root, 'backups', 'sets', set, name), 'x'.repeat(100));

    await expect(run('check')).rejects.toMatchObject({ name: 'UnreadableBackup' });
  },
);

it.each(['../keys', '2027-01-30T02-00-00Z', ''])(
  'with the name "%s" should say that there is no such backup',
  async (name) => {
    await expect(run('check', name)).rejects.toThrow('There is no such backup');
  },
);

it('with something else than the private key should refuse it without showing it', async () => {
  environment['BACKUP_PRIVATE_KEY_FILE'] = join(root, 'keys', 'backup-public-key.pem');

  await expect(run('check')).rejects.toThrow('Invalid configuration: BACKUP_PRIVATE_KEY_FILE');
});

it('with a directory that is not named should say which', async () => {
  environment['BACKUP_DIRECTORY'] = '';

  await expect(run('list')).rejects.toThrow('BACKUP_DIRECTORY');
});
