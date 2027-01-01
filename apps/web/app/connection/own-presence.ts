import { limits, type Id, type Presence } from '@zukumi/model';

const pause = 50;
const idle: Presence = { pointer: null, selection: [], writing: null, moving: null };

export interface OwnPresencePorts {
  readonly send: (presence: Presence) => void;
  /** The others do not have the object, so naming it would tell who has made it. */
  readonly isKeptBack: (object: Id) => boolean;
}

/** Where the person works, as the others learn it. */
export class OwnPresence {
  readonly #ports: OwnPresencePorts;
  #presence: Presence = idle;
  #isQuiet = false;
  /** Known also while nobody may be told. */
  #writing: Id | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(ports: OwnPresencePorts) {
    this.#ports = ports;
  }

  /** Only what the person does anew is told afterwards, everything else has come from before. */
  setQuiet(isQuiet: boolean): void {
    if (this.#isQuiet === isQuiet) return;
    this.#isQuiet = isQuiet;
    this.#presence = idle;
  }

  isWriting(object: Id): boolean {
    return this.#writing === object;
  }

  show(change: Partial<Presence>): void {
    if (change.writing !== undefined) this.#writing = change.writing;
    if (this.#isQuiet) return;
    // A laser pointer only belongs to the place it was told with.
    const { laser, ...before } = this.#presence;
    const isStill = laser === true && !('pointer' in change);
    this.#presence = { ...before, ...(isStill && { laser }), ...change };
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.send();
    }, pause);
  }

  /** Everything about these notes that the next message would tell the others. */
  forget(notes: ReadonlySet<Id>): void {
    const { selection, writing, moving } = this.#presence;
    this.#presence = {
      ...this.#presence,
      selection: selection.filter((id) => !notes.has(id)),
      writing: writing !== null && notes.has(writing) ? null : writing,
      moving: moving?.objects.some((id) => notes.has(id)) === true ? null : moving,
    };
  }

  /** Names at most as many objects as the server accepts. More would end the connection. */
  send(): void {
    const { selection, moving, writing, ...rest } = this.#presence;
    const isOpen = (id: Id): boolean => !this.#ports.isKeptBack(id);
    const some = (ids: readonly Id[]): Id[] => ids.filter(isOpen).slice(0, limits.presenceObjects);
    this.#ports.send({
      ...rest,
      writing: writing !== null && isOpen(writing) ? writing : null,
      selection: some(selection),
      moving: moving === null ? null : { ...moving, objects: some(moving.objects) },
    });
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}
