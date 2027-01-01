import type { Intent, WritingSession } from '@zukumi/engine';
import { isOneLine, plainText, textOf, type BoardObject } from '@zukumi/model';
import type { CarriedField } from '../first-sentence/carried';
import {
  listenForObject,
  openStartField,
  type StartedText,
  type StartField,
  type StartListener,
} from './start-field';
import { charactersOf, draftOf, storable, type BegunText } from './begun-texts';
import type { WritingHost } from './writing-desk';
import { writingKey } from './writing-keys';
import type { WritingBoard } from './writing-contract';

export type WriteIntent = Extract<Intent, { type: 'write' }>;

/** Where somebody began to write before the full field was there. */
interface Beginning {
  readonly intent: WriteIntent;
  readonly isInvitation: boolean;
  /** Takes the field instead of the canvas. */
  readonly host: WritingHost | null;
  readonly writing: WritingSession | null;
  readonly field: StartField;
}

export interface EarlyText extends Pick<Beginning, 'intent' | 'isInvitation' | 'host'> {
  readonly typed: StartedText;
  /** The person has gone on to something else already. */
  readonly isLeft: boolean;
}

export interface EarlyWritingPorts {
  readonly engine: WritingBoard['engine'];
  readonly parent: HTMLElement;
  labelFor: (object: BoardObject) => string;
  /** The object the person is writing in, `null` for none. */
  changed: (object: BoardObject | null) => void;
  /** What kept a text from being taken is over. */
  composed: () => void;
  /** Something pasted has no room in the text. */
  full: () => void;
}

/** Writing on a board whose full field is still loading. Nothing typed there is lost. */
export class EarlyWriting {
  readonly #ports: EarlyWritingPorts;
  readonly #left: Beginning[] = [];
  #current: Beginning | null = null;
  /** Listens after the person has finished, until the object is on the board. */
  #listener: StartListener | null = null;

  constructor(ports: EarlyWritingPorts) {
    this.#ports = ports;
  }

  /** Whether there is something that must not be lost. */
  get isWritten(): boolean {
    return this.#current !== null && hasText(this.#current.field.take());
  }

  /** What a reload would lose. */
  get begun(): readonly BegunText[] {
    return [...this.#left, ...(this.#current === null ? [] : [this.#current])]
      .map(({ intent: { object, field: name, draft }, field }) => ({
        object: object.id,
        field: name,
        text: charactersOf(field.soFar),
        typed: storable(field.soFar),
        draft: draft ? draftOf(object) : null,
      }))
      .filter(({ text }) => text !== '');
  }

  /** Whether a text cannot be taken yet, also one already left. */
  get isHeld(): boolean {
    const all = [...this.#left, ...(this.#current === null ? [] : [this.#current])];
    return all.some(({ field }) => field.take() === null);
  }

  get isOpen(): boolean {
    return this.#current !== null;
  }

  get hasFocus(): boolean {
    return this.#current?.field.hasFocus === true;
  }

  begin(
    intent: WriteIntent,
    isInvitation: boolean,
    host: WritingHost | null = null,
    carried: CarriedField | null = null,
  ): void {
    this.leave();
    const { engine, parent, labelFor, composed, full } = this.#ports;
    const { object, field: name } = intent;
    const text = textOf(object, name);
    if (text === undefined) return;
    if (intent.draft) engine.setDraft(object);
    // Elsewhere on the page the canvas goes on drawing the text.
    const isEmpty = plainText(text.content) === '' && host === null;
    const writing = isEmpty ? engine.beginWriting(object.id, name) : null;
    const field = openStartField({
      parent: host?.element ?? parent,
      writing,
      carried,
      label: labelFor(object),
      keyOf: (event) => {
        const key = writingKey(event);
        // From an empty invitation, Tab leads to everything else on the page.
        const isTab = key === 'next_right' || key === 'previous';
        if (isTab && (host !== null || (isInvitation && !hasText(field.take())))) return null;
        return key ?? enterKey(event, object, name);
      },
      // Arrows lead from cell to cell.
      goesOn: () => object.kind === 'table',
      left: () => {
        this.leave();
        if (host !== null) host.left();
        else if (this.#left.length === 0) engine.focus();
        else {
          this.#listener?.close();
          engine.focus();
          this.#listener = listenForObject();
        }
      },
      composed,
      full,
    });
    this.#current = { intent, isInvitation, host, writing, field };
    field.focus();
    this.#ports.changed(object);
  }

  /** The caret stays where it was. */
  refocus(): void {
    this.#current?.field.focus();
  }

  /** Goes on to something else. What has been typed waits for the full field. */
  leave(): void {
    const current = this.#current;
    if (current === null) return;
    this.#current = null;
    const isWritten = hasText(current.field.take());
    if (isWritten) {
      current.field.rest();
      this.#left.push(current);
    } else {
      this.#close(current);
      if (current.intent.draft && !current.isInvitation) this.#ports.engine.setDraft(null);
    }
    this.#ports.changed(null);
  }

  /** Takes all fields away, also the one that is not part of the page. */
  close(): void {
    this.takeKeys();
    for (const beginning of this.#left.splice(0)) this.#close(beginning);
    if (this.#current !== null) this.#close(this.#current);
    this.#current = null;
  }

  /** Forgets the wish to write. Says whether there was one. */
  takeBack(): boolean {
    const current = this.#current;
    if (current === null) return false;
    this.#current = null;
    this.#close(current);
    if (current.intent.draft) this.#ports.engine.setDraft(null);
    this.#ports.changed(null);
    return true;
  }

  /** What has been pressed since the person has finished. Nothing if they have gone elsewhere. */
  takeKeys(): readonly KeyboardEvent[] {
    const keys = this.#listener?.close() ?? [];
    this.#listener = null;
    return keys;
  }

  /**
   * Hands everything over in its order. The plain fields only go once the full one has the focus, so
   * that no key falls between and the keyboard of a tablet stays. Has to wait while a text is held.
   * An empty invitation only stays if the person goes on with it.
   */
  handOver(open: (text: EarlyText) => void, goesOn: boolean): void {
    const current = this.#current;
    const typed = current?.field.take() ?? null;
    this.#current = null;
    for (const beginning of this.#left.splice(0)) {
      const text = beginning.field.take();
      if (text !== null) this.#pass(beginning, text, true, open);
    }
    if (current === null || typed === null) return;
    if (current.isInvitation && !goesOn && !hasText(typed)) {
      // Meanwhile the person has chosen something else on the page.
      this.#close(current);
      this.#ports.changed(null);
    } else this.#pass(current, typed, false, open);
  }

  #pass(
    { intent, isInvitation, host, writing, field }: Beginning,
    typed: StartedText,
    isLeft: boolean,
    open: (text: EarlyText) => void,
  ): void {
    writing?.end();
    open({ intent, isInvitation, host, typed, isLeft });
    field.close();
  }

  #close({ writing, field }: Beginning): void {
    writing?.end();
    field.close();
  }
}

function hasText(typed: StartedText | null): boolean {
  return typed?.text !== '' || typed.held.length > 0;
}

/** Enter leads on from a topic and out of a title. Everywhere else it begins a line. */
function enterKey(
  { key, shiftKey }: KeyboardEvent,
  { kind }: BoardObject,
  field: string,
): 'enter' | 'leave' | null {
  if (key !== 'Enter' || shiftKey) return null;
  if (isOneLine(kind, field)) return 'leave';
  return kind === 'mindmap_node' ? 'enter' : null;
}
