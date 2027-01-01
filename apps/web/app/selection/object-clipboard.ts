import {
  assigneesOf,
  clipboardCopies,
  outerRect,
  tableWithOnly,
  withContent,
  type BoardObject,
  type DocumentView,
  type Id,
  type Point,
  type Rect,
} from '@zukumi/model';
import type * as copies from '../clipboard/copies';
import { clipHtml, clipText, isLargeClip, readClip, type Clip } from '../clipboard/board-clip';
import {
  peopleIn,
  withCopiedPeople,
  withoutFigures,
  type CopiedPeople,
} from '../clipboard/copied-people';
import type { InCharge } from '../clipboard/kept-assignees';
import { readLargeClip } from '../clipboard/read-large-clip';
import { besideOthers, nextOffset, type LastCopy } from '../clipboard/repeat-offset';
import { highestOrder } from '../connection/adoption';
import { takesClipboard } from '../keyboard/areas';
import { untilLoaded } from '../loading/retry';
import type { ActionSurroundings } from './action-surroundings';
import { unionOf } from './move';

interface PastedWith {
  readonly inCharge?: InCharge;
  /** The round of the moment of pasting, if that keeps the name. */
  readonly unnamedBy?: Id | undefined;
}

/** Copies objects, on the board itself or by way of the clipboard. */
export class ObjectClipboard {
  readonly #surroundings: ActionSurroundings;
  /** Loaded only when it is needed, because it brings the text format along. */
  readonly #loadCopies: () => Promise<typeof copies>;
  #lastCopy: LastCopy | null = null;
  /** Who took care of what has been cut last. The clipboard names nobody, as other programs read it. */
  #inCharge: InCharge = new Map();
  /** Pasting needs them each time, unlike the people in charge. */
  #copiedPeople: CopiedPeople = new Map();

  constructor(surroundings: ActionSurroundings) {
    this.#surroundings = surroundings;
    this.#loadCopies = untilLoaded(() => import('../clipboard/copies'), surroundings.askAgain);
  }

  async duplicate(objects: readonly BoardObject[], by: Point): Promise<void> {
    const view = this.#view();
    if (view === undefined) return;
    const held = withHeld(objects, view);
    await this.#prepare(this.#insert([...held, ...linesAmong(held, view)], () => by));
  }

  /** Copies made one after the other keep the distance of the first one. */
  repeatedOffset(): Point {
    const ids = this.#surroundings.selected.value.map(({ id }) => id);
    return nextOffset(this.#lastCopy, ids, (id) => this.#boundsOf(id));
  }

  async write(): Promise<boolean> {
    const { board, clipboardRefused } = this.#surroundings;
    const objects = this.#clipped();
    const parts = { 'text/plain': clipText(objects), 'text/html': clipHtml({ board, objects }) };
    const blobs = Object.entries(parts).map(
      ([type, content]) => [type, new Blob([content], { type })] as const,
    );
    try {
      await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(blobs))]);
      this.#inCharge = new Map();
      return true;
    } catch {
      clipboardRefused();
      return false;
    }
  }

  async read(): Promise<void> {
    try {
      for (const item of await navigator.clipboard.read()) await this.#take(item);
    } catch {
      this.#surroundings.clipboardRefused();
    }
  }

  /** Whether the event was meant for the board and has been dealt with. */
  copy(event: ClipboardEvent): boolean {
    const { board, selected } = this.#surroundings;
    const { clipboardData } = event;
    if (!this.#isForBoard(event) || clipboardData === null || selected.value.length === 0) {
      return false;
    }
    const objects = this.#clipped();
    clipboardData.setData('text/plain', clipText(objects));
    clipboardData.setData('text/html', clipHtml({ board, objects }));
    this.#inCharge = new Map();
    event.preventDefault();
    return true;
  }

  /** To be called when what the clipboard has just taken is about to be deleted. */
  keepInCharge(): void {
    const view = this.#view();
    if (view === undefined) return;
    const cut = withHeld(this.#surroundings.selected.value, view);
    this.#inCharge = new Map(cut.map((object) => [object.id, assigneesOf(object)]));
  }

  paste(event: ClipboardEvent): void {
    const { clipboardData } = event;
    if (!this.#isForBoard(event) || clipboardData === null) return;
    if (!this.#surroundings.mayEdit.value) return;
    const text = clipboardData.getData('text/plain');
    const html = clipboardData.getData('text/html');
    const isLarge = isLargeClip(html) && !isWaitingForText();
    if (isLarge) void this.#prepare(this.#pasteLarge(html, text));
    else if (!this.#hasPasted(clipboardData, text, readClip(html))) return;
    event.preventDefault();
    // Otherwise the field that waits for text would take the objects.
    event.stopPropagation();
  }

  /** Text goes on where the person is about to write. */
  #hasPasted(clipboardData: DataTransfer, text: string, clip: Clip | null): boolean {
    const hasTaken = clip === null && this.#hasTakenFiles(clipboardData);
    if (hasTaken) return true;
    if (clip === null && isWaitingForText()) return false;
    if (clip === null) this.#pasteText(text);
    else void this.#prepare(this.#pasteClip(clip));
    return true;
  }

  /** Office programs add a picture of the text. Files bring their name along, but no markup. */
  #hasTakenFiles(data: DataTransfer): boolean {
    const mayBeFiles = data.getData('text/plain') === '' || data.getData('text/html') === '';
    return mayBeFiles && this.#pasteFiles(Array.from(data.files));
  }

  async #take(item: ClipboardItem): Promise<void> {
    const read = async (type: string): Promise<string> =>
      item.types.includes(type) ? (await item.getType(type)).text() : '';
    const html = await read('text/html');
    const clip = await (isLargeClip(html) ? readLargeClip(html) : readClip(html));
    const picture = item.types.find((type) => type.startsWith('image/'));
    const text = await read('text/plain');
    if (clip !== null) await this.#prepare(this.#pasteClip(clip));
    else if (picture !== undefined && text === '') this.#pasteFiles([await item.getType(picture)]);
    else this.#pasteText(text);
  }

  async #pasteLarge(html: string, text: string): Promise<void> {
    const at = this.#surroundings.placeToPaste();
    const clip = await readLargeClip(html);
    if (clip === null) this.#pasteText(text);
    else await this.#pasteClip(clip, at);
  }

  /** The place is taken before the wait, because the pointer may move on meanwhile. */
  async #pasteClip(clip: Clip, at = this.#surroundings.placeToPaste()): Promise<void> {
    const { board, bringPictures } = this.#surroundings;
    if (clip.board !== board) {
      // The pictures may take until after the round.
      const unnamedBy = this.#surroundings.desk()?.unnamedBy;
      const objects = await bringPictures({ ...clip, objects: withoutFigures(clip.objects) });
      await this.#pasteObjects(objects, at, { unnamedBy });
      return;
    }
    // Only once, because everything after that is one more copy.
    const inCharge = this.#inCharge;
    this.#inCharge = new Map();
    const objects = withCopiedPeople(clip.objects, this.#view(), this.#copiedPeople);
    await this.#pasteObjects(objects, at, { inCharge });
  }

  /** The middle comes to lie under the pointer, or in the middle of the view. */
  async #pasteObjects(
    objects: readonly BoardObject[],
    at: Point | undefined,
    pastedWith?: PastedWith,
  ): Promise<void> {
    const byId = new Map(objects.map((object) => [object.id, object]));
    const rectOf = (object: BoardObject): Rect => outerRect(object, (id) => byId.get(id));
    const area = unionOf(objects.map(rectOf));
    const { hidesNotes } = this.#surroundings;
    const open = objects.find(({ kind }) => kind !== 'note' || !hidesNotes());
    const first = open ?? objects[0];
    if (first === undefined || area === null || at === undefined) return;
    const by = { x: at.x - area.x - area.width / 2, y: at.y - area.y - area.height / 2 };
    await this.#insert(
      objects,
      (view) => besideOthers(rectOf(first), by, this.#taken(view, open !== undefined)),
      pastedWith,
    );
  }

  /** The place of something open must not tell others that a hidden note lies there. */
  #taken(view: DocumentView, isOpen: boolean): Rect[] {
    const { isHidden } = this.#surroundings;
    return Array.from(view.ids())
      .filter((id) => !isOpen || !isHidden(id))
      .flatMap((id) => this.#boundsOf(id) ?? []);
  }

  async #insert(
    objects: readonly BoardObject[],
    offset: (view: DocumentView) => Point,
    { inCharge = new Map(), unnamedBy }: PastedWith = {},
  ): Promise<void> {
    const { copiesInTurns, withInCharge } = await this.#loadCopies();
    const { desk, mayEdit } = this.#surroundings;
    const board = desk();
    const view = board?.session?.view;
    if (board === null || view === undefined || !mayEdit.value) return;
    const { operations, texts, select, pair, copyOf } = await copiesInTurns(objects, {
      view,
      by: offset(view),
      above: highestOrder(view),
      newId: () => crypto.randomUUID(),
      heightOf: (object) => board.engine.sizeOf(object).height,
    });
    // Many copies take a while, and the person may have left the board or lost the right meanwhile.
    if (desk() !== board || !this.#surroundings.mayEdit.value) return;
    const complete = withInCharge(operations, copyOf, this.#stillInCharge(inCharge));
    board.perform(complete, select, texts, unnamedBy);
    this.#lastCopy = pair;
  }

  /**
   * Only of what is really gone from the board. Others must not learn from the people in charge what a
   * hidden note is about.
   */
  #stillInCharge(inCharge: InCharge): InCharge {
    const view = this.#view();
    if (view === undefined || this.#surroundings.hidesNotes()) return new Map();
    return new Map([...inCharge].filter(([id]) => view.get(id) === undefined));
  }

  /** Of a table only the chosen row or column, because cutting removes no more than that. */
  #clipped(): BoardObject[] {
    const line = this.#surroundings.engineState.value?.chosenLine ?? null;
    if (line === null) return this.#wholeObjects(linesAmong);
    return this.#wholeObjects(() => []).map((object) =>
      object.kind === 'table' ? tableWithOnly(object, line) : object,
    );
  }

  /** In reading order, with everything the selected frames hold. What comes along follows at the end. */
  #wholeObjects(alongWith: typeof linesAmong): BoardObject[] {
    const view = this.#view();
    if (view === undefined) return [];
    const objects = withHeld(this.#surroundings.selected.value, view).toSorted((a, b) => {
      const [first, second] = [this.#boundsOf(a.id), this.#boundsOf(b.id)];
      if (first === null || second === null) return 0;
      return first.y === second.y ? first.x - second.x : first.y - second.y;
    });
    this.#copiedPeople = peopleIn(objects);
    return clipboardCopies(
      [...objects, ...alongWith(objects, view)],
      (id) => view.get(id),
      (id) => this.#boundsOf(id)?.height,
    );
  }

  #pasteText(text: string): void {
    const { placeToPaste, pasteText } = this.#surroundings;
    const at = placeToPaste();
    if (at !== undefined && text.trim() !== '') pasteText(text, at);
  }

  #pasteFiles(files: readonly Blob[]): boolean {
    const { placeToPaste, pasteFiles } = this.#surroundings;
    const at = placeToPaste();
    return at !== undefined && files.length > 0 && pasteFiles(files, at);
  }

  /** The event itself names where text was selected last, which may be somewhere else. */
  #isForBoard({ type }: ClipboardEvent): boolean {
    const { host } = this.#surroundings;
    return host.value !== null && takesClipboard(type, host.value);
  }

  async #prepare(work: Promise<void>): Promise<void> {
    await (this.#surroundings.desk()?.prepare(work) ?? work);
  }

  #view(): DocumentView | undefined {
    return this.#surroundings.desk()?.session?.view;
  }

  #boundsOf(id: Id): Rect | null {
    return this.#surroundings.desk()?.engine.bounds(id) ?? null;
  }
}

function isWaitingForText(): boolean {
  const waiting = document.activeElement?.closest('[data-waiting]') ?? null;
  return waiting !== null;
}

function withHeld(objects: readonly BoardObject[], view: DocumentView): BoardObject[] {
  const ids = withContent(
    objects.map(({ id }) => id),
    view,
  );
  return Array.from(ids).flatMap((id) => view.get(id) ?? []);
}

/** The connectors between the objects that are not among them. */
function linesAmong(objects: readonly BoardObject[], view: DocumentView): BoardObject[] {
  const ids = new Set(objects.map(({ id }) => id));
  return Array.from(view.ids()).flatMap((id) => {
    const object = ids.has(id) ? undefined : view.get(id);
    if (object?.kind !== 'connector') return [];
    const { start, end } = object.props;
    const isBetween = [start, end].every((each) => each.object !== null && ids.has(each.object));
    return isBetween ? [object] : [];
  });
}
