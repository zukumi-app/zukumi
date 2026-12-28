import { placeGap, type Point, type Rect, type RoomPlan } from '@zukumi/model';
import type { RoomSession } from '../contract.ts';
import type { Mark } from '../render/encode.ts';
import type { Acting } from './acting.ts';
import { startSizeOf } from './commands.ts';
import { axisAt, lineMark, Room } from './room.ts';

/** Makes and closes room between objects. */
export class RoomPlans {
  readonly #acting: Acting;
  readonly #room: Room;

  constructor(acting: Acting) {
    this.#acting = acting;
    this.#room = new Room(acting.scene, acting.hand);
  }

  get plan(): RoomPlan | null {
    return this.#room.plan;
  }

  cancel(): void {
    this.#room.cancel();
  }

  /** Own hidden notes stay where they are. */
  #open(axis: 'x' | 'y', line: number): RoomPlan {
    const isFixed = this.#acting.board.settings.isFixed ?? (() => false);
    return this.#room.open(axis, line, this.#acting.openDocument, isFixed);
  }

  /** With a pointer, whoever makes room does not hear from the start how far that is possible. */
  start(axis: 'x' | 'y', line: number): void {
    const { least, most } = this.#open(axis, line);
    if (least === 0 && most === 0) this.#acting.emit({ type: 'nothing_beyond', axis });
  }

  makeForNote(at: Point): void {
    const { open, board } = this.#acting;
    const axis = axisAt(at, open.layers);
    const { width, height } = startSizeOf(board.settings.templates.note);
    this.start(axis, at[axis]);
    this.widen((axis === 'x' ? width : height) + placeGap, false);
    this.finish();
  }

  widen(distance: number, isExact: boolean): void {
    const { board, viewport, openDocument } = this.#acting;
    const { grid = null } = board.settings;
    const snap = (wanted: number): number =>
      grid === null || isExact
        ? viewport.snap({ x: wanted, y: 0 }).x
        : Math.round(wanted / grid.size) * grid.size;
    this.#room.widen(distance, openDocument, snap);
  }

  finish(): void {
    const acting = this.#acting;
    const operations = this.#room.finish(acting.openDocument);
    // Whoever has moved nothing tries it at another place.
    if (operations.length === 0) return;
    if (acting.tool === 'room') acting.putToolAway();
    acting.commit(operations, acting.selection.ids);
  }

  session(axis: 'x' | 'y'): RoomSession {
    const { board, viewport } = this.#acting;
    const plan = this.#open(axis, viewport.camera.toBoard(this.#cornerOfSelection())[axis]);
    board.changed();
    const ifOpen = (act: () => void) => (): void => {
      if (this.#room.plan === plan) act();
      board.changed();
    };
    return {
      least: plan.least,
      most: plan.most,
      held: plan.held.size,
      widen: (distance) => {
        ifOpen(() => {
          this.#room.widen(distance, this.#acting.openDocument, (wanted) => wanted);
        })();
      },
      finish: ifOpen(() => {
        this.finish();
      }),
      cancel: ifOpen(() => {
        this.#room.cancel();
      }),
    };
  }

  /** On the screen, or the middle of the view without a selection. */
  #cornerOfSelection(): Point {
    const { board, viewport } = this.#acting;
    const bounds = board.selectionBounds;
    const { width, height } = viewport.camera.size;
    return bounds === null
      ? { x: width / 2, y: height / 2 }
      : { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
  }

  /** What shows the room that is being made, or where that would be. */
  marks(visible: Rect, isIdle: boolean): Mark[] {
    const { hoverPoint, makesRoom, viewport, open } = this.#acting;
    if (hoverPoint === null || !makesRoom || !isIdle) {
      return this.#room.marks(visible);
    }
    const at = viewport.camera.toBoard(hoverPoint);
    const axis = axisAt(at, open.layers);
    return [lineMark(axis, at[axis], visible)];
  }
}
