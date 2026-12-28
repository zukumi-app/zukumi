import type { Id, QueuedTransaction } from '@zukumi/model';
import type { QueueStorage, StoredText } from '../queue-storage';

/** Behaves like the storage of the browser and survives a session. */
export class MemoryQueue implements QueueStorage {
  readonly queued = new Map<Id, QueuedTransaction>();
  readonly texts = new Map<Id, StoredText>();

  load(): ReturnType<QueueStorage['load']> {
    return Promise.resolve({ queued: [...this.queued.values()], texts: [...this.texts.values()] });
  }

  save({
    put = [],
    remove = [],
    keep = [],
    forget = [],
  }: Parameters<QueueStorage['save']>[0]): Promise<void> {
    for (const id of remove) this.queued.delete(id);
    for (const item of put) this.queued.set(item.transaction.id, structuredClone(item));
    for (const text of keep) this.texts.set(text.id, text);
    for (const id of forget) this.texts.delete(id);
    return Promise.resolve();
  }

  close(): void {
    // Nothing to give back.
  }
}
