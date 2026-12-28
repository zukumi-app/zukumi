import { clientMessageSchema, serverMessageSchema } from '@zukumi/model';
import type { Id, ServerMessage, TransactionRule } from '@zukumi/model';
import type { HiddenNote, HiddenNoteDraft, HiddenResult, RoundInfo } from '@zukumi/model/service';
import type { OpenSocket, SocketEvents } from '../connection/live-connection';
import { workshopState } from '../workshop/test-support';

/** A round that runs from now on, without an end. */
export function openRound(change: Partial<RoundInfo> = {}): RoundInfo {
  return {
    id: '00000000-0000-4000-8000-0000000000f1',
    endsAt: null,
    remainingMs: null,
    area: { type: 'view', rect: { x: 0, y: 0, width: 4_000, height: 3_000 } },
    durationMs: null,
    names: 'shown',
    others: 'sheets',
    look: null,
    startsAt: new Date(Date.now() - 1).toISOString(),
    shownAt: null,
    ...change,
  };
}

/** During a round nobody adds a note or changes a text in the open. */
export const lockedByRound: TransactionRule = ({ before, after }) => {
  if (after?.kind !== 'note') return null;
  const isWritten =
    before !== undefined && before.texts['text']?.content !== after.texts['text']?.content;
  return before === undefined || isWritten ? 'locked_by_round' : null;
};

const latency = 20;

/** The part of the server that keeps hidden notes, in front of the simulated board. */
export class RoundServer {
  round: RoundInfo | null = null;
  readonly saved = new Map<Id, HiddenNote>();
  readonly received: HiddenNoteDraft[] = [];
  greetsNotesFirst = false;
  /** Milliseconds a greeting is on its way. */
  greetingTakes = 0;
  answer: (note: HiddenNoteDraft) => Partial<HiddenResult> = () => ({});
  readonly #browsers = new Set<SocketEvents>();

  /** Adds hidden notes to a connection with the board. */
  behind(openSocket: OpenSocket): OpenSocket {
    return (events) => {
      const socket = openSocket({
        opened: events.opened,
        received: (text) => {
          // The browser answers at once, and the greeting does not know about that yet.
          const notes = [...this.saved.values()];
          events.received(text);
          if (serverMessageSchema.parse(JSON.parse(text)).type !== 'catch_up') return;
          this.#browsers.add(events);
          this.#greet(events, notes);
        },
        closed: () => {
          this.#browsers.delete(events);
          events.closed();
        },
      });
      return {
        close: socket.close,
        send: (text) => {
          const message = clientMessageSchema.parse(JSON.parse(text));
          if (message.type === 'hidden_note') this.#save(message.note, events);
          else socket.send(text);
        },
      };
    };
  }

  change(round: RoundInfo | null): void {
    this.round = round;
    for (const events of this.#browsers) this.#tellRound(events);
  }

  /** Two parts of the server greet on their own, so nothing depends on their order. */
  #greet(events: SocketEvents, notes: HiddenNote[]): void {
    const tellNotes = () => {
      if (this.round === null) return;
      say(events, { type: 'own_hidden_notes', round: this.round.id, notes, isDone: false });
    };
    const steps = [
      () => {
        this.#tellRound(events);
      },
      tellNotes,
    ];
    const greet = () => {
      for (const step of this.greetsNotesFirst ? steps.toReversed() : steps) step();
    };
    if (this.greetingTakes === 0) greet();
    else setTimeout(greet, this.greetingTakes);
  }

  #tellRound(events: SocketEvents): void {
    say(events, { type: 'workshop', state: workshopState({ round: this.round }) });
  }

  #save(note: HiddenNoteDraft, events: SocketEvents): void {
    this.received.push(note);
    const isOver = this.round?.id !== note.round || this.round.shownAt !== null;
    const { id, version } = note;
    const isOutdated = (this.saved.get(id)?.version ?? 0) >= version;
    const kept = isOutdated ? 'outdated' : 'saved';
    const status = isOver ? 'round_over' : kept;
    const result: HiddenResult = { id, version, status, place: null, ...this.answer(note) };
    if (result.status === 'saved') this.saved.set(id, { ...note, frame: null });
    setTimeout(() => {
      say(events, { type: 'hidden_results', results: [result] });
      if (result.status !== 'outdated' || this.round === null) return;
      const notes = [...this.saved.values()];
      say(events, { type: 'own_hidden_notes', round: this.round.id, notes, isDone: false });
    }, latency);
  }
}

function say(events: SocketEvents, message: ServerMessage): void {
  events.received(JSON.stringify(message));
}
