import type { BoardClient, Id } from '@zukumi/model';
import type { HiddenWriting } from '../rounds/hidden-writing';
import type { LateNotes } from './late-notes';
import type { LiveConnection } from './live-connection';
import type { OwnPresence } from './own-presence';
import type { OwnSteps } from './own-steps';
import type { SafeKeeping } from './safe-keeping';
import type { SessionEvents, SessionPorts } from './session-contract';
import type { SessionStatus } from './session-status';

type HidingPorts = ConstructorParameters<typeof HiddenWriting>[0];

interface HidingSurroundings extends Pick<SessionPorts, 'clock' | 'newId'> {
  readonly client: BoardClient;
  readonly connection: LiveConnection;
  readonly keeping: SafeKeeping;
  readonly status: SessionStatus;
  readonly events: SessionEvents;
  readonly presence: OwnPresence;
  readonly steps: OwnSteps;
  readonly lateNotes: LateNotes;
}

/** What hidden notes do to everything else on the open board. */
export function hidingPorts({
  client,
  connection,
  keeping,
  status,
  events,
  presence,
  steps,
  lateNotes,
  clock,
  newId,
}: HidingSurroundings): HidingPorts {
  return {
    board: client,
    ...{ clock, newId, isWriting: (note: Id) => presence.isWriting(note) },
    send: ({ draft, origin }) => {
      connection.send({
        type: 'hidden_note',
        note: draft,
        ...(origin === undefined ? {} : { origin }),
      });
    },
    store: (change) => {
      keeping.storeHidden(change);
      status.update({});
    },
    changed: (ids) => {
      if (ids.size > 0) events.changed(ids);
    },
    placed: (ids) => {
      events.placed(ids);
    },
    refused: (text, cause) => {
      keeping.keepText(text, cause);
      keeping.forgetOnceStored(text.object);
    },
    rejected: (cause) => {
      events.rejected(cause);
    },
    unnamed: (notes) => {
      presence.forget(notes);
      steps.forget(notes);
      events.unnamed(notes);
    },
    late: (note, step) => {
      void lateNotes.settle(note, step);
    },
  };
}
