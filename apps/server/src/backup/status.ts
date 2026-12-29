import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isMissing } from './backup-set.ts';

const time = z.iso.datetime().nullable();

const statusSchema = z.object({
  lastBackupAt: time,
  /** Of the last attempt. `null` if it has succeeded. */
  failure: z.string().nullable(),
  failedAt: time,
  /** When the list of deletions was last known to be complete. */
  changesSavedAt: time,
});

export type BackupStatus = z.infer<typeof statusSchema>;

const unknown: BackupStatus = {
  lastBackupAt: null,
  failure: null,
  failedAt: null,
  changesSavedAt: null,
};

/** Tells other containers how the backups are doing, without giving them access to any. */
export class StatusFile {
  private readonly path: string;
  private lane: Promise<unknown> = Promise.resolve();

  constructor(directory: string) {
    this.path = join(directory, 'backup.json');
  }

  async read(): Promise<BackupStatus> {
    try {
      return statusSchema.parse(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      if (isMissing(error)) return unknown;
      throw error;
    }
  }

  /** One after the other, so that none undoes what another one has changed. */
  update(changes: Partial<BackupStatus>): Promise<void> {
    const result = this.lane.then(async () => {
      const status = { ...(await this.read()), ...changes };
      await writeFile(`${this.path}.part`, JSON.stringify(status));
      await rename(`${this.path}.part`, this.path);
    });
    this.lane = result.catch(() => undefined);
    return result;
  }
}
