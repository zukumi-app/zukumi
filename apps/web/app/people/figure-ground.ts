import type { Engine } from '@zukumi/engine';
import {
  isAssignable,
  type Assignable,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Point,
  type Rect,
} from '@zukumi/model';
import { readonly, shallowRef, type Ref } from 'vue';
import type { ArrangingBoard } from '../notes/arranging';
import type { AssigningState } from './assigning';

export interface FiguresBoard extends Omit<ArrangingBoard, 'engine' | 'preview' | 'session'> {
  readonly session:
    | (NonNullable<ArrangingBoard['session']> & {
        /** Others must not be able to tell from a figure where the note is. */
        isHidden: (id: Id) => boolean;
      })
    | null;
  readonly engine: ArrangingBoard['engine'] &
    Pick<
      Engine,
      | 'bounds'
      | 'dropTargetAt'
      | 'focus'
      | 'freePlace'
      | 'gridPlaces'
      | 'markTarget'
      | 'run'
      | 'select'
    >;
  preview: (source: 'arrange' | 'figure', objects: readonly BoardObject[]) => void;
}

interface FiguresHost {
  contains: (other: Node | null) => boolean;
  getBoundingClientRect: () => Point;
}

export interface FiguresSurroundings {
  board: () => FiguresBoard | null;
  /** Lies exactly under the canvas. */
  readonly host: Readonly<Ref<FiguresHost | null>>;
  mayEdit: () => boolean;
  /** While nobody may be named, figures stand on notes and cards like anywhere else. */
  assigning: () => AssigningState;
  /** The person has tried to put somebody in charge on a board that does not want it. */
  refuse: () => void;
  /** Selected objects the person may change. */
  chosen: () => readonly BoardObject[];
  isFixed: (object: BoardObject) => boolean;
}

/** What the page needs to know of a pointer to follow it. */
export type PointerPlace = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;

export interface OpenGround {
  readonly on: FiguresBoard;
  readonly view: DocumentView;
}

export interface BelowPointer {
  readonly target: BoardObject | undefined;
  readonly at: Point;
  readonly view: DocumentView;
}

/** The own person among them has a place of its own. */
const mostRecent = 5;

/** The board as far as figures and people in charge need it. */
export class FigureGround {
  readonly #around: FiguresSurroundings;
  readonly #recent = shallowRef<readonly Id[]>([]);
  readonly recent = readonly(this.#recent);

  constructor(around: FiguresSurroundings) {
    this.#around = around;
  }

  get board(): FiguresBoard | null {
    return this.#around.board();
  }

  /** Null as long as the person may not change anything. */
  current(): OpenGround | null {
    const on = this.board;
    const view = on?.session?.view;
    return on === null || view === undefined || !this.#around.mayEdit() ? null : { on, view };
  }

  remember(person: Id | null): void {
    if (person === null) return;
    const others = this.#recent.value.filter((id) => id !== person);
    this.#recent.value = [person, ...others].slice(0, mostRecent);
  }

  mayAssign(): boolean {
    return this.#around.assigning() === 'on';
  }

  mayName(): boolean {
    return this.#around.assigning() !== 'unnamed';
  }

  isFixed(object: BoardObject): boolean {
    return this.#around.isFixed(object);
  }

  refuse(): void {
    this.#around.refuse();
  }

  /** All that is meant by an object: the whole selection if it belongs to it. */
  meantBy(target: Assignable): Assignable[] {
    const chosen = this.#around.chosen();
    return chosen.some(({ id }) => id === target.id) ? this.openOnes(chosen) : [target];
  }

  /** What only this person sees keeps nobody in charge. */
  openOnes(objects: readonly BoardObject[]): Assignable[] {
    return objects.filter(
      (object): object is Assignable =>
        isAssignable(object) && this.board?.session?.isHidden(object.id) !== true,
    );
  }

  /** Null while the pointer is not over the canvas. */
  below({ clientX, clientY }: PointerPlace, kinds: readonly ObjectKind[]): BelowPointer | null {
    const now = this.current();
    const host = this.#around.host.value;
    const box = host?.getBoundingClientRect();
    const isOver = host?.contains(document.elementFromPoint(clientX, clientY));
    if (now === null || box === undefined || isOver !== true) return null;
    const pointer = { x: clientX - box.x, y: clientY - box.y };
    const { object, at } = now.on.engine.dropTargetAt(pointer, kinds);
    return { target: object === null ? undefined : now.view.get(object), at, view: now.view };
  }

  showInHand(target: BoardObject | null, objects: readonly BoardObject[]): void {
    this.board?.engine.markTarget(target?.id ?? null);
    this.board?.preview('figure', objects);
  }

  /** Where the others in a frame are. */
  takenIn(frame: Id, without: ReadonlySet<Id>): Rect[] {
    const now = this.current();
    if (now === null) return [];
    return [...now.view.ids()].flatMap((id) => {
      const isInside = now.view.get(id)?.props.parent === frame && !without.has(id);
      const isUnseen = now.on.session?.isHidden(id) === true;
      return isInside && !isUnseen ? (now.on.engine.bounds(id) ?? []) : [];
    });
  }
}
