import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestBackup } from './request-backup.ts';
import { requestFile } from './run-backups.ts';
import { StatusFile } from './status.ts';

let directory: string;
let status: StatusFile;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-request-'));
  status = new StatusFile(directory);
});

afterEach(async () => {
  await rm(directory, { recursive: true });
});

const ask = () => requestBackup({ exchangeDirectory: directory, statusDirectory: directory }, 5);
const isAsked = () => vi.waitFor(() => access(join(directory, requestFile)));

it('with a backup that began before the request should wait for the next one', async () => {
  const earlier = new Date(Date.now() - 1000).toISOString();
  const done = vi.fn();
  const asking = ask().then(done);
  await isAsked();
  const read = vi.spyOn(StatusFile.prototype, 'read');

  await status.update({ lastBackupAt: earlier });
  await vi.waitFor(() => {
    expect(read.mock.calls.length).toBeGreaterThan(3);
  });
  const callsBefore = done.mock.calls.length;
  await status.update({ lastBackupAt: new Date().toISOString() });
  await asking;

  expect(callsBefore).toBe(0);
  expect(done).toHaveBeenCalledOnce();
});

it('with a backup that fails after the request should say why', async () => {
  const asking = expect(ask()).rejects.toThrow('backup_failed');
  await isAsked();

  await status.update({ failure: 'backup_failed', failedAt: new Date().toISOString() });

  await asking;
});
