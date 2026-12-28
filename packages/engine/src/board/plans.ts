import type { Rect, RoomPlan } from '@zukumi/model';
import type { GestureName, GridSession, RoomSession } from '../contract.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import type { Mark } from '../render/encode.ts';
import type { Acting } from './acting.ts';
import type { GridChoice } from './grid-choice.ts';
import type { RoomPlans } from './room-plans.ts';

/** Room and grids: what the board shows until the person confirms it or gives up. */
export class Plans {
  readonly #acting: Acting;
  /** Ends the gesture that goes on right now. */
  readonly #abort: () => void;
  #room: RoomPlans | null = null;
  #grid: GridChoice | null = null;

  constructor(acting: Acting, abort: () => void) {
    this.#acting = acting;
    this.#abort = abort;
  }

  get #plan(): RoomPlan | null {
    return this.#room?.plan ?? null;
  }

  get isOpen(): boolean {
    return this.#plan !== null || this.#grid !== null;
  }

  /** Along which axis room is being made. */
  get roomAxis(): 'x' | 'y' | null {
    return this.#plan?.axis ?? null;
  }

  get gesture(): GestureName {
    const { name } = this.#acting.gestures;
    if (name !== 'none') return name;
    if (this.#grid !== null) return 'grid';
    return this.#plan === null ? 'none' : 'room';
  }

  /** Without a trace. */
  giveUp(): void {
    this.#room?.cancel();
    if (this.#grid === null) return;
    this.#grid = null;
    this.#acting.previews.finishReshape();
  }

  forgetMissing(): void {
    if (this.#grid?.isIn(this.#acting.board.document) === false) this.giveUp();
  }

  /** Nothing of it happens before the code is there, but then all of it in turn. */
  withRoom(act: (room: RoomPlans) => void): void {
    this.#acting.withLaterWork(({ RoomPlans: Rooms }) => {
      this.#room ??= new Rooms(this.#acting);
      act(this.#room);
    });
  }

  /** Without a pointer, step by step. Only once the code for it is there. */
  makeRoom(axis: 'x' | 'y'): RoomSession {
    const { ready } = this.#acting.laterWork;
    if (ready === null) throw new Error('What makes room is not there yet');
    this.giveUp();
    this.#abort();
    this.#acting.stopWriting();
    this.#room ??= new ready.RoomPlans(this.#acting);
    return this.#room.session(axis);
  }

  /** What shows the room that is being made, or where it would be. */
  roomMarks(visible: Rect): Mark[] {
    const { ready } = this.#acting.laterWork;
    if (ready === null) return [];
    this.#room ??= new ready.RoomPlans(this.#acting);
    return this.#room.marks(visible, this.gesture === 'none');
  }

  /** Whether at least two selected things are free to be put in order. */
  get canFormGrid(): boolean {
    return this.#acting.mayReshape && this.#acting.selected.units.length > 1;
  }

  formGrid(): GridSession | null {
    const acting = this.#acting;
    this.#abort();
    this.giveUp();
    acting.stopWriting();
    if (!this.canFormGrid || !areLaterPartsHere()) return null;
    const { GridChoice: Choice, gridParts, gridSession } = later();
    const grid = new Choice(
      gridParts(acting.selected.units, acting.sceneFor(acting.selection.ids)),
    );
    this.#grid = grid;
    this.#showGrid(grid);
    return gridSession(grid, {
      isShown: () => this.#grid === grid,
      show: () => {
        this.#showGrid(grid);
      },
      changed: () => {
        acting.board.changed();
      },
      zoom: () => acting.viewport.camera.view.zoom,
      save: () => {
        this.#grid = null;
        acting.saveReshaped();
      },
      giveUp: () => {
        this.giveUp();
      },
    });
  }

  #showGrid(grid: GridChoice): void {
    const { previews, board } = this.#acting;
    previews.changeAll(grid.changes(board.document));
    board.changed();
  }
}
