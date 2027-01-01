import type { BoardObject, Operation } from '@zukumi/model';
import { cellSizeOf, resizedCell, startMarksOf, type Resized, type SizeCommand } from './cell-look';
import type { CurrentWriting } from './current-writing';
import {
  objectInkOf,
  objectSizeOf,
  recoloredObject,
  resizedObject,
  withOwnLook,
} from './object-size';
import type { TextCommand } from './text-commands';
import type { TextFormat } from './text-field';
import { toolOf, toolsFor } from './text-tools';
import type { BarCommand, InkCommand, WritingDeskOptions } from './writing-contract';
import type { WritingDocument } from './writing-document';

type Direction = 'undo' | 'redo';

function isForWords(command: TextCommand): boolean {
  const tool = toolOf(command);
  return tool === 'switches' || tool === 'color';
}

interface CellSizingPorts {
  readonly current: () => CurrentWriting | null;
  /** What is typed already goes ahead, in a step of its own. */
  readonly beginStep: () => void;
}

/** Changes the size and colour of all words somebody writes in, and tells the bar about it. */
export class CellSizing {
  readonly #options: Pick<WritingDeskOptions, 'engine' | 'session' | 'formatted'>;
  readonly #ports: CellSizingPorts;
  #format: TextFormat | null = null;
  /** How much was written ahead of each size, so that undo takes everything back in its order. */
  readonly #sized = new WeakMap<WritingDocument, Readonly<Record<Direction, number[]>>>();

  constructor(options: WritingDeskOptions, ports: CellSizingPorts) {
    this.#options = options;
    this.#ports = ports;
  }

  show(format: TextFormat | null): void {
    this.#format = format;
    const current = this.#ports.current();
    const object = current === null ? null : this.#shownIn(current);
    const field = current?.start.field ?? '';
    const size =
      object === null ? null : (cellSizeOf(object, field) ?? objectSizeOf(object, field));
    const ink = object === null ? null : objectInkOf(object);
    this.#options.formatted(format === null ? null : { ...format, size, ink });
  }

  /** The object has changed. An empty cell may begin with another look, and the bar offer other tools. */
  follow(): void {
    const current = this.#ports.current();
    const object = current === null ? null : this.#shownIn(current);
    if (current === null || object === null) return;
    const { field } = current.start;
    current.field.beginWith(startMarksOf(object, field));
    if (this.#format !== null) this.show({ ...this.#format, tools: toolsFor(object, field) });
  }

  run(command: BarCommand): void {
    if (command.type === 'size' || command.type === 'ink') this.#changeAll(command);
    else if (!this.takes(command)) this.#ports.current()?.field.run(command);
  }

  /** A look for all words of a text on a line, which it keeps. Says whether the command is one. */
  takes(command: TextCommand): boolean {
    const isForAll = this.#format !== null && this.#format.marked === null;
    if (!isForAll || !isForWords(command)) return false;
    if (this.#ports.current()?.start.object.kind !== 'connector') return false;
    this.#change(command, withOwnLook);
    return true;
  }

  /** Gives all words one size, or the colour that their object keeps. Single ones lose their own. */
  #changeAll(command: SizeCommand | InkCommand): void {
    if (command.type === 'ink') {
      this.#change({ type: 'color', color: null }, (object) =>
        recoloredObject(object, command.color),
      );
      return;
    }
    const { fontSize } = command;
    this.#change(
      { type: 'share', share: null },
      (object, field) =>
        resizedCell(object, field, fontSize) ?? resizedObject(object, field, fontSize),
    );
  }

  #change(
    plain: TextCommand,
    changed: (object: BoardObject, field: string) => Resized | null,
  ): void {
    this.#ports.beginStep();
    const current = this.#ports.current();
    const object = current === null ? null : this.#shownIn(current);
    if (current === null || object === null) return;
    const resized = changed(object, current.start.field);
    if (resized !== null && current.isDraft) {
      current.start = { ...current.start, object: resized.object };
      this.#options.engine.setDraft(resized.object);
      current.field.run(plain);
    } else if (!current.isDraft) this.#save(current, resized, plain);
    this.show(this.#format);
    current.field.refocus();
  }

  #save({ document, field }: CurrentWriting, resized: Resized | null, plain: TextCommand): void {
    const { session } = this.#options;
    const { place, generation } = document;
    const change = document.changeAside(() => {
      field.run(plain);
    });
    const operations: Operation[] = resized === null ? [] : [resized.operation];
    if (change !== null)
      operations.push({ op: 'text', ...place, generation, update: change.update });
    if (operations.length === 0) return;
    const selected = [place.object];
    session.perform({
      operations,
      ...(change !== null && {
        texts: [document.ownText],
        contents: [{ ...place, before: change.before, after: document.content }],
      }),
      selectBefore: selected,
      selectAfter: selected,
    });
    // Undo needs them at once later on.
    void session.textTools();
    const { undo = [] } = this.#sized.get(document) ?? {};
    this.#sized.set(document, { undo: [...undo, document.inputs.undoStack.length], redo: [] });
  }

  /** Takes back or repeats a size, if it is its turn. Says whether it was. */
  revert(direction: Direction): boolean {
    const document = this.#ports.current()?.document;
    if (document === undefined) return false;
    const sized = this.#sized.get(document) ?? { undo: [], redo: [] };
    const written = document.inputs.undoStack.length;
    if (sized[direction].at(-1) !== written) return false;
    sized[direction].pop();
    if (direction === 'undo') this.#ports.beginStep();
    if (!this.#revertOnBoard(direction)) return false;
    sized[direction === 'undo' ? 'redo' : 'undo'].push(written);
    return true;
  }

  /** What was typed since is taken back in the field already, so the board only skips it. */
  #revertOnBoard(direction: Direction): boolean {
    const { session } = this.#options;
    let action = session[direction]();
    while (action?.type === 'text') action = session[direction]();
    return action !== null;
  }

  /** The object of the open field as it is now. */
  #shownIn({ isDraft, start }: CurrentWriting): BoardObject | null {
    return isDraft ? start.object : (this.#options.session.view.get(start.object.id) ?? null);
  }
}
