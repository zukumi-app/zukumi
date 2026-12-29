import type { Engine } from '@zukumi/engine';
import type { DocumentView, Id } from '@zukumi/model';
import { readingMs } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import type { BoardCore } from './core';
import { isPlainlySeen, type Seen } from './notes-ahead';
import type { Now } from './types';

interface Surroundings extends Seen {
  readonly desk: {
    readonly engine: Pick<Engine, 'bounds' | 'select'> & {
      readonly camera: Pick<Engine['camera'], 'include'>;
    };
    readonly session: { readonly view: Pick<DocumentView, 'get'> } | null;
  } | null;
  readonly acting: Pick<BoardCore['acting'], 'isActing'>;
  readonly tellers: Pick<BoardCore['tellers'], 'text'>;
  readonly elements: Seen['elements'] & { readonly host: Now<unknown> };
}

/** Leaves the board to the texts a round has brought, and then shows the way to those not in view. */
export function roundRevealing(core: Surroundings): (changed: ReadonlySet<Id>) => void {
  function notesAmong(ids: Iterable<Id>): readonly Id[] {
    return [...ids].filter((id) => core.desk?.session?.view.get(id)?.kind === 'note');
  }

  function offerWay(revealed: readonly Id[]): void {
    // Somebody may have left the board or deleted notes meanwhile.
    if (core.elements.host.value === null) return;
    const notes = notesAmong(revealed);
    if (notes.every((id) => isPlainlySeen(core, core.desk?.engine.bounds(id)))) return;
    showNotice({
      text: core.tellers.text('rounds.shown', { count: notes.length }),
      action: {
        label: core.tellers.text('rounds.show'),
        run: () => core.desk?.engine.camera.include(notes),
      },
    });
  }

  return (changed) => {
    const notes = notesAmong(changed);
    if (notes.length === 0) return;
    // What belongs to a selection would cover some of the notes.
    if (!core.acting.isActing()) core.desk?.engine.select([]);
    setTimeout(offerWay, readingMs, notes);
  };
}
