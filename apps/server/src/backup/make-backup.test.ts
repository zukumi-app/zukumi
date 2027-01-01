import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { backupSets, nameOf, readManifest } from './backup-set.ts';
import { decryptFile } from './encryption.ts';
import { expireBackups } from './expire-backups.ts';
import { makeBackup } from './make-backup.ts';

const { publicKey, privateKey } = generateKeyPairSync('x25519');
const [first, second] = ['ab'.repeat(32), 'cd'.repeat(32)] as const;
const night = new Date('2027-01-31T02:00:00.000Z');
const daysLater = (days: number) => new Date(night.getTime() + days * 24 * 60 * 60_000);
const board = randomUUID();
let root: string;
let backups: string;
let media: string;
let settingsKeyPath: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zukumi-backup-'));
  [backups, media] = [join(root, 'backups'), join(root, 'media')];
  await Promise.all([mkdir(backups), mkdir(join(media, board), { recursive: true })]);
  settingsKeyPath = join(root, 'key');
  await writeFile(settingsKeyPath, 'key for settings');
  await writeFile(join(media, board, first), 'first picture');
  return () => rm(root, { recursive: true });
});

async function dumpDatabase(): Promise<string> {
  const path = join(root, 'dump');
  await writeFile(path, 'all tables');
  return path;
}

const backUp = (at: Date) =>
  makeBackup({ dumpDatabase, mediaDirectory: media, settingsKeyPath }, backups, publicKey, at);

const picture = (name: string) => join(backups, 'pictures', board, name);

it('with a database and a picture should store both encrypted and keep no dump', async () => {
  const name = await backUp(night);

  const { database, pictures, startedAt } = await readManifest(backups, name);
  await decryptFile(
    join(backups, 'sets', name, 'database'),
    join(root, 'a'),
    privateKey,
    'database',
  );
  await decryptFile(picture(first), join(root, 'b'), privateKey, `${board}/${first}`);
  expect([name, startedAt]).toEqual(['2027-01-31T02-00-00Z', night.toISOString()]);
  expect(pictures).toEqual([`${board}/${first}`]);
  expect(database.bytes).toBeGreaterThan(0);
  expect(await readFile(join(root, 'a'), 'utf8')).toBe('all tables');
  expect(await readFile(join(root, 'b'), 'utf8')).toBe('first picture');
  await expect(stat(join(root, 'dump'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('with settings only the server can read should store their key encrypted', async () => {
  const name = await backUp(night);

  const stored = join(backups, 'sets', name, 'settings-key');
  await decryptFile(stored, join(root, 'a'), privateKey, 'settings-key');
  expect(await readFile(join(root, 'a'), 'utf8')).toBe('key for settings');
  expect(await readFile(stored, 'utf8')).not.toContain('key for settings');
});

it('with no key for the settings should leave no backup that looks finished', async () => {
  await rm(settingsKeyPath);

  await expect(backUp(night)).rejects.toMatchObject({ code: 'ENOENT' });

  expect(await readdir(join(backups, 'sets'))).toEqual([]);
});

it('with a picture stored before should not write it again', async () => {
  await backUp(night);
  const before = await stat(picture(first));
  await writeFile(join(media, board, second), 'second picture');

  const name = await backUp(daysLater(1));

  expect((await stat(picture(first))).mtimeMs).toBe(before.mtimeMs);
  expect((await readManifest(backups, name)).pictures).toHaveLength(2);
});

it('with files that are no finished pictures should leave them out', async () => {
  await writeFile(join(media, `${randomUUID()}.part`), 'half');
  await writeFile(join(media, board, `${second}.gone`), 'put aside');

  const name = await backUp(night);

  expect((await readManifest(backups, name)).pictures).toEqual([`${board}/${first}`]);
});

it('with a database that cannot be read should leave no backup that looks finished', async () => {
  const failing = {
    dumpDatabase: () => Promise.reject(new Error('gone')),
    ...{ mediaDirectory: media, settingsKeyPath },
  };

  const attempt = makeBackup(failing, backups, publicKey, night);

  await expect(attempt).rejects.toThrow('gone');
  expect(await readdir(join(backups, 'sets'))).toEqual([]);
});

it('with what an interruption has left should clean it up and not count it', async () => {
  await mkdir(join(backups, 'sets', '2027-01-30T02-00-00Z.part'), { recursive: true });
  const before = await backupSets(backups);

  await backUp(night);

  expect(before).toEqual([]);
  expect(await readdir(join(backups, 'sets'))).toEqual(['2027-01-31T02-00-00Z']);
});

it('with backups older than 30 days should delete them with the pictures only they need', async () => {
  await backUp(night);
  await rm(join(media, board, first));
  await writeFile(join(media, board, second), 'second picture');
  await backUp(daysLater(30));

  const kept = await expireBackups(backups, daysLater(30));
  const afterwards = await expireBackups(backups, daysLater(31));

  expect(kept).toEqual({ sets: 0, pictures: 0 });
  expect(afterwards).toEqual({ sets: 1, pictures: 1 });
  expect(await readdir(join(backups, 'pictures', board))).toEqual([second]);
});

it('with an update that has not ended should keep every backup, but not longer than promised', async () => {
  const name = await backUp(night);
  await backUp(new Date(night.getTime() + 60 * 60_000));
  await mkdir(join(backups, '.update'));
  const record = join(backups, '.update', 'state');
  await writeFile(record, '');
  const isThere = async () => (await backupSets(backups)).some((set) => set.name === name);

  await expireBackups(backups, daysLater(3));
  const afterThreeDays = await isThere();
  await expireBackups(backups, daysLater(31));

  expect(afterThreeDays).toBe(true);
  expect(await isThere()).toBe(false);
});

it('with an update that has ended should delete again what is not the last of its day', async () => {
  await backUp(night);
  await backUp(new Date(night.getTime() + 60 * 60_000));

  expect(await expireBackups(backups, daysLater(3))).toMatchObject({ sets: 1 });
});

it('with a backup every hour should keep all of two days and then the last one of each day', async () => {
  const hours = Array.from(
    { length: 4 * 24 },
    (_, hour) => new Date(night.getTime() + hour * 60 * 60_000),
  );
  // One real backup is enough, because each waits several times until the disk has written it.
  const original = join(backups, 'sets', await backUp(night));
  const copies = hours.slice(1).map((hour) => join(backups, 'sets', nameOf(hour)));
  await Promise.all(copies.map((copy) => cp(original, copy, { recursive: true })));
  const now = hours.at(-1) ?? night;

  await expireBackups(backups, now);

  // The newest one is from 1:00 on the fourth of February.
  const kept = (await backupSets(backups)).map(({ name }) => name);
  expect(kept.slice(0, 3)).toEqual([
    '2027-01-31T23-00-00Z',
    '2027-02-01T23-00-00Z',
    '2027-02-02T01-00-00Z',
  ]);
  // From there on every hour, 48 hours back and the newest itself.
  expect(kept).toHaveLength(2 + 49);
});

it('with nothing but an old backup should keep it', async () => {
  const name = await backUp(night);

  await expireBackups(backups, daysLater(400));

  expect((await backupSets(backups)).map((set) => set.name)).toEqual([name]);
  expect(await readdir(join(backups, 'pictures', board))).toEqual([first]);
});

it('with a list that cannot be read should fail before a picture is lost', async () => {
  const name = await backUp(night);
  await backUp(daysLater(1));
  await writeFile(join(backups, 'sets', name, 'manifest.json'), '{');

  await expect(expireBackups(backups, daysLater(2))).rejects.toThrow();

  expect(await readdir(join(backups, 'pictures', board))).toEqual([first]);
});

it('with a list of deletions should keep it for 40 days', async () => {
  await backUp(daysLater(40));
  const changes = join(backups, 'changes');
  await mkdir(changes);
  await writeFile(join(changes, '2027-01-31.jsonl'), '');
  await writeFile(join(changes, '2027-01-30.jsonl'), '');

  await expireBackups(backups, daysLater(40));

  expect(await readdir(changes)).toEqual(['2027-01-31.jsonl']);
});
