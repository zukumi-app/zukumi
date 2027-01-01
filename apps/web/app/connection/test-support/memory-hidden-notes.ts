import type { Id } from '@zukumi/model';
import type { HiddenStorage, StoredHiddenNote } from '../../rounds/hidden-storage';

export class MemoryHiddenNotes implements HiddenStorage {
  readonly notes = new Map<Id, StoredHiddenNote>();

  load(): Promise<StoredHiddenNote[]> {
    return Promise.resolve([...this.notes.values()]);
  }

  left(): Promise<StoredHiddenNote[]> {
    return Promise.resolve([]);
  }

  save({ put = [], remove = [] }: Parameters<HiddenStorage['save']>[0]): Promise<void> {
    for (const note of put) this.notes.set(note.draft.id, structuredClone(note));
    for (const id of remove) this.notes.delete(id);
    return Promise.resolve();
  }

  close(): void {
    // Nothing to give back.
  }
}
