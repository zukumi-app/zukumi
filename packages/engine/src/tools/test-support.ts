import type { Id, Point, Rect } from '@zukumi/model';
import { contains, grow, intersects } from '../geometry.ts';
import type { Snap } from '../snapping/snap.ts';
import { GestureRunner } from './gesture-runner.ts';
import type { Begin, Effect, Gesture, PointerInput, ToolContext } from './tool.ts';

/** A board of plain rectangles at 100 %, with its corner in the corner of the canvas. */
export interface TestBoard {
  objects: Record<Id, Rect>;
  selection: Id[];
  context: Partial<ToolContext>;
}

export function createBoard(changes: Partial<TestBoard> = {}): TestBoard {
  return {
    objects: { a: noteAt(100, 100), b: noteAt(400, 100) },
    selection: [],
    context: {},
    ...changes,
  };
}

export function noteAt(x: number, y: number): Rect {
  return { x, y, width: 200, height: 200 };
}

const noSnap = (): Snap => ({ by: { x: 0, y: 0 }, guides: [] });

function contextOf({ objects, selection, context }: TestBoard): ToolContext {
  const entries = Object.entries(objects);
  return {
    zoom: 1,
    selection,
    readOnly: false,
    multiSelect: false,
    picks: false,
    asksAssignee: true,
    penInUse: false,
    snapping: { move: noSnap, place: noSnap, resize: noSnap, corner: (point) => point },
    toBoard: (point) => point,
    unitOf: (object) => [object],
    onSameLine: () => [],
    isFixed: () => false,
    objectAt: (point, tolerance) =>
      entries.findLast(([, rect]) => contains(grow(rect, tolerance), point))?.[0] ?? null,
    gripAt: () => null,
    checkAt: () => null,
    captionAt: () => null,
    assigneeAt: () => null,
    isGivable: () => false,
    takerAt: () => null,
    connectionPointAt: () => null,
    objectsIn: (area) =>
      entries.filter(([, rect]) => intersects(rect, area)).map(([object]) => object),
    reshapingOf: () => null,
    noteFrom: () => null,
    scalable: null,
    isCovered: () => false,
    ...context,
  };
}

/** A person with a pointer. Collects what the gestures want to happen, and selects like the board. */
export class TestPointer {
  readonly effects: Effect[] = [];
  readonly runner = new GestureRunner();
  readonly #board: TestBoard;
  readonly #begin: Begin;
  readonly #input: Partial<PointerInput>;

  constructor(board: TestBoard, begin: Begin, input: Partial<PointerInput> = {}) {
    this.#board = board;
    this.#begin = begin;
    this.#input = input;
  }

  down(at: Point, changes: Partial<PointerInput> = {}): this {
    return this.#send('down', at, changes);
  }

  move(at: Point, changes: Partial<PointerInput> = {}): this {
    return this.#send('move', at, changes);
  }

  up(at: Point, changes: Partial<PointerInput> = {}): this {
    return this.#send('up', at, changes);
  }

  click(at: Point, changes: Partial<PointerInput> = {}): this {
    return this.down(at, changes).up(at, changes);
  }

  rest(time: number): this {
    return this.#take(this.runner.wait(time, contextOf(this.#board)));
  }

  escape(): this {
    return this.#take(this.runner.abort(contextOf(this.#board)));
  }

  /** The browser takes a pointer away. */
  lose(pointer: number): this {
    return this.#take(this.runner.lose(pointer, contextOf(this.#board)));
  }

  /** Takes over a gesture that has begun elsewhere. What it does at once is not recorded. */
  adopt(gesture: Gesture): void {
    this.runner.adopt(gesture, contextOf(this.#board), 1);
  }

  /** The names of the effects so far. */
  get kinds(): string[] {
    return this.effects.map(({ type }) => type);
  }

  last<T extends Effect['type']>(type: T): Extract<Effect, { type: T }> | undefined {
    return this.effects.findLast(
      (effect): effect is Extract<Effect, { type: T }> => effect.type === type,
    );
  }

  #send(type: PointerInput['type'], at: Point, changes: Partial<PointerInput>): this {
    const input: PointerInput = {
      pointer: 1,
      device: 'mouse',
      button: 0,
      shift: false,
      exact: false,
      alt: false,
      adds: false,
      clicks: 1,
      time: 0,
      trail: [{ at, pressure: 0.5 }],
      ...this.#input,
      ...changes,
      type,
      at,
    };
    return this.#take(this.runner.handle(input, this.#begin, contextOf(this.#board)));
  }

  #take(effects: readonly Effect[]): this {
    this.effects.push(...effects);
    for (const effect of effects) {
      if (effect.type === 'select') this.#board.selection = [...effect.objects];
    }
    return this;
  }
}
