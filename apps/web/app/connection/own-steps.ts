import {
  creationLike,
  createHistory,
  reverseOperations,
  textOf,
  type DocumentView,
  type History,
  type HistoryAction,
  type HistoryStep,
  type Id,
  type SentOperation,
  type OwnText,
  type PendingStep,
  type QueuedTransaction,
  type SettledTransaction,
  type TransactionResult,
} from '@zukumi/model';
import { untilLoaded } from '../loading/retry';
import type { Gesture, SessionPorts, TextTools } from './session-contract';

const savedAtOnce: Extract<TransactionResult, { status: 'accepted' }> = {
  transaction: '',
  status: 'accepted',
  seq: 0,
  overruled: [],
  previous: {},
};

/** Objects the server has made for the person. */
interface Arrival {
  readonly objects: readonly Id[];
  readonly resolve: () => void;
}

export interface OwnStepsPorts {
  readonly session: Pick<SessionPorts, 'historyStore' | 'askAgain'>;
  readonly view: DocumentView;
  readonly pending: () => readonly QueuedTransaction[];
  readonly submit: (
    operations: readonly SentOperation[],
    texts: readonly OwnText[],
    step: PendingStep | undefined,
  ) => void;
  /** Undo would now take back something else than before. */
  readonly stepped: () => void;
}

/** What undo and redo of this person know. */
export class OwnSteps {
  readonly #ports: OwnStepsPorts;
  #history: History;
  #textTools: TextTools | null = null;
  #arriving: Arrival[] = [];

  constructor(ports: OwnStepsPorts) {
    this.#ports = ports;
    this.#history = createHistory(ports.session.historyStore.read());
  }

  /** Nothing from before counts on a board that was replaced. */
  startOver(): void {
    this.#history = createHistory();
  }

  record(gesture: Gesture): void {
    this.#history.record(stepOf(gesture, this.#ports.view));
    this.#ports.stepped();
  }

  /** Names the transactions that bring the gesture recorded last to the server. */
  sentAs(transactions: readonly Id[]): void {
    this.#history.sentAs(transactions);
  }

  settle(settled: SettledTransaction): void {
    this.#history.settle(settled.transaction, settled.result, settled);
  }

  /** Nobody else can change hidden notes, so for undo they count as saved from the start. */
  settleHidden(operations: readonly SentOperation[]): void {
    this.#history.settle({ id: '', operations: [...operations] }, savedAtOnce);
  }

  /** The steps stored so far would still name the notes, even if the page breaks down now. */
  forget(notes: ReadonlySet<Id>): void {
    this.#history.forget(notes);
    this.#ports.session.historyStore.writeNow((most) => this.#history.serialize(most));
  }

  store(): void {
    this.#ports.session.historyStore.write((most) => this.#history.serialize(most));
  }

  async textTools(): Promise<TextTools> {
    this.#textTools ??= await untilLoaded(
      () => import('@zukumi/model/text'),
      this.#ports.session.askAgain,
    )();
    return this.#textTools;
  }

  apply(direction: 'undo' | 'redo'): HistoryAction | null {
    const { view, pending, submit, stepped } = this.#ports;
    const action = this.#history[direction]({
      get: (id) => view.get(id),
      ids: () => view.ids(),
      pending: pending(),
    });
    if (action?.type === 'operations') {
      action.aside?.[direction]();
      const operations = [...action.operations, ...this.#textOperations(action.texts)];
      if (operations.length > 0) submit(operations, action.texts, action.step);
    }
    this.store();
    if (action !== null) stepped();
    return action;
  }

  /** Waits until new objects of the server are on the board. They count as one own step. */
  takeOver(objects: readonly Id[]): Promise<void> {
    return new Promise((resolve) => {
      this.#arriving.push({ objects, resolve });
      this.recordArrived();
    });
  }

  recordArrived(): void {
    const isThere = (id: Id): boolean => this.#ports.view.get(id) !== undefined;
    const arrived = this.#arriving.filter(({ objects }) => objects.every(isThere));
    this.#arriving = this.#arriving.filter((each) => !arrived.includes(each));
    for (const { objects, resolve } of arrived) {
      this.#recordCreated(objects);
      resolve();
    }
  }

  #recordCreated(objects: readonly Id[]): void {
    const { view, stepped } = this.#ports;
    const created = objects.flatMap((id) => view.get(id) ?? []);
    const operations = created.flatMap((object) =>
      object.kind === 'hidden_sheet' ? [] : [creationLike(object, object.id)],
    );
    this.#history.record({
      ...reverseOperations(operations, view),
      selectBefore: [],
      selectAfter: [...objects],
    });
    const seq = Math.max(...created.map(({ createdSeq }) => createdSeq));
    this.#history.settle({ id: '', operations }, { ...savedAtOnce, seq });
    this.store();
    stepped();
  }

  #textOperations(texts: readonly OwnText[]): SentOperation[] {
    return texts.map(({ object, field, content }): SentOperation => {
      const target = this.#ports.view.get(object);
      const text = target === undefined ? undefined : textOf(target, field);
      if (text === undefined || this.#textTools === null)
        throw new Error('Undo names a text that cannot be changed');
      const update = this.#textTools.contentUpdate(text, content);
      return { op: 'text', object, field, generation: text.generation, update };
    });
  }
}

function stepOf(gesture: Gesture, view: DocumentView): HistoryStep {
  const { operations, selectBefore = [], selectAfter = [], phase, contents = [], aside } = gesture;
  return {
    ...reverseOperations(operations, view),
    selectBefore: [...selectBefore],
    selectAfter: [...selectAfter],
    ...(phase !== undefined && { text: phase }),
    ...(contents.length > 0 && { contents: [...contents] }),
    ...(aside !== undefined && { aside }),
  };
}
