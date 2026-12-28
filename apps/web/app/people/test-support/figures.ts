import type { BoardObject } from '@zukumi/model';
import { vi, type Mock } from 'vitest';
import { shallowRef } from 'vue';
import { FakeEngine, mountSetup, viewOf } from '../../board/test-support';
import type { AssigningState } from '../assigning';
import type { FiguresBoard, FiguresSurroundings, PointerPlace } from '../figure-ground';
import { useFigures, type Figures } from '../use-figures';

export const perform = vi.fn<FiguresBoard['perform']>();

export const preview = vi.fn<FiguresBoard['preview']>();

export function forgetCalls(): void {
  vi.resetAllMocks();
}

export function forgetPage(): void {
  vi.unstubAllGlobals();
}

/** What a test can change about the page. */
interface Changing {
  assigning: AssigningState;
  chosen: readonly BoardObject[];
  mayEdit: boolean;
  isOver: boolean;
}

export const now: Changing = {
  assigning: 'on',
  chosen: [],
  mayEdit: true,
  isOver: true,
};

export const refuse = vi.fn<() => void>();

export function beginAnew(): void {
  now.mayEdit = true;
  now.isOver = true;
  now.assigning = 'on';
  now.chosen = [];
}

interface OpenedFigures {
  readonly figures: Figures;
  readonly engine: FakeEngine;
  readonly unmount: () => void;
}

export function openWithEngine(
  host: FiguresSurroundings['host']['value'],
  objects: readonly BoardObject[],
  isHidden: (id: string) => boolean = () => false,
): OpenedFigures {
  const engine = new FakeEngine({ onIntent: vi.fn<() => void>(), onState: vi.fn<() => void>() });
  const board = { engine, session: { view: viewOf(...objects), isHidden }, preview, perform };
  const { result: figures, unmount } = mountSetup(() =>
    useFigures({
      board: () => board,
      host: shallowRef(host),
      mayEdit: () => now.mayEdit,
      assigning: () => now.assigning,
      refuse,
      chosen: () => now.chosen,
      isFixed: ({ props }) => props.locked,
    }),
  );
  return { figures, engine, unmount };
}

export const open = (...objects: BoardObject[]): Figures => openWithEngine(null, objects).figures;

export const removed = vi.fn();

/** What the page does with events of the pointer, by their name. */
export const listeners = new Map<string, (event: object) => void>();

/** The pointer is over the canvas unless a test says otherwise. */
export function overCanvas(...objects: BoardObject[]): OpenedFigures {
  listeners.clear();
  vi.stubGlobal(
    'addEventListener',
    (name: string, listener: (event: object) => void, options?: AddEventListenerOptions) => {
      listeners.set(name, listener);
      // An aborted signal takes the listener away, like in a browser.
      options?.signal?.addEventListener('abort', () => {
        removed(name, listener);
      });
    },
  );
  vi.stubGlobal('removeEventListener', removed);
  vi.stubGlobal('document', { elementFromPoint: () => null });
  const host = { contains: () => now.isOver, getBoundingClientRect: () => ({ x: 0, y: 0 }) };
  return openWithEngine(host, objects);
}

export const pointerAt = (clientX: number, clientY: number): PointerPlace => ({
  pointerId: 1,
  clientX,
  clientY,
});

export const keyOf = (key: string): { key: string; stopPropagation: Mock } => ({
  key,
  stopPropagation: vi.fn(),
});

export const press = (event: object): void => listeners.get('keydown')?.(event);
