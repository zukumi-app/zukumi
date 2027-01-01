import { areTextsLocked, limits, textOf, type Id } from '@zukumi/model';
import { checkedUpdate } from '@zukumi/model/text';
import { saveMeasuredWidth } from './measured-width';
import type { CheckedItem, WritingDeskOptions } from './writing-contract';
import { WritingDocument, type WritingPlace } from './writing-document';

/** What has been written from opening a field to leaving it or changing something else, as steps for undo. */
export class WritingPhases {
  readonly #options: Pick<WritingDeskOptions, 'engine' | 'session' | 'checked'>;
  readonly #documents = new Map<Id, WritingDocument>();

  constructor(options: Pick<WritingDeskOptions, 'engine' | 'session' | 'checked'>) {
    this.#options = options;
  }

  remember(document: WritingDocument): void {
    this.#documents.set(document.phase, document);
    const [oldest] = this.#documents.keys();
    if (this.#documents.size > limits.historySteps && oldest !== undefined)
      this.#documents.delete(oldest);
  }

  /** The last phase in a field, `null` if nobody has written there. */
  latestIn({ object, field }: WritingPlace): WritingDocument | null {
    const isThere = ({ place }: WritingDocument): boolean =>
      place.object === object && place.field === field;
    return [...this.#documents.values()].findLast(isThere) ?? null;
  }

  forgetAll(): void {
    this.#documents.clear();
  }

  /** Takes back or repeats all that was typed in a phase. */
  revert(phase: Id, direction: 'undo' | 'redo'): void {
    const document = this.#documents.get(phase);
    const { session, engine } = this.#options;
    if (document === undefined) return;
    const { object, field } = document.place;
    const target = session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    if (text === undefined) return;
    document.receive(text);
    const update = document.revert(direction, phase);
    if (update !== null) {
      const { generation, content, ownText } = document;
      session.applyText([{ op: 'text', object, field, generation, update }], [ownText]);
      const writing = engine.beginWriting(object, field);
      writing.setContent(content);
      saveMeasuredWidth(session, object, writing);
      writing.end();
    }
    engine.select([object]);
    engine.camera.ensureVisible(object);
  }

  /** Ticks an item of a check list without a field, or opens it again. */
  check({ object, field, paragraph, checked }: CheckedItem): void {
    const { session } = this.#options;
    const target = session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    if (target === undefined || text === undefined || areTextsLocked(target)) return;
    // Someone may have changed the lines since the person has pressed.
    if (text.content.content[paragraph]?.attrs?.list !== 'check') return;
    const phase = crypto.randomUUID();
    const document = new WritingDocument({ object, field }, text, phase, () => undefined);
    document.change(checkedUpdate(text, paragraph, checked));
    const update = document.takeUpdate();
    if (update === null) return;
    session.perform({
      operations: [{ op: 'text', object, field, generation: text.generation, update }],
      texts: [document.ownText],
      phase: { object, field, phase },
      selectBefore: [object],
      selectAfter: [object],
    });
    this.remember(document);
    this.#options.checked(checked);
  }
}
