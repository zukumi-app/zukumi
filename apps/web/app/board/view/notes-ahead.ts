import type { Engine, EngineState } from '@zukumi/engine';
import type { Id, Point, Rect } from '@zukumi/model';
import type { RoundInfo } from '@zukumi/model/service';
import type { BoardSession } from '~/connection/board-session';
import { isInPlainView, rectOnCanvas, viewOfRect, type CanvasSize } from '~/rounds/visible-rect';
import type { Now } from './types';

/** The parts of the board that tell what of it the person sees. */
export interface Seen {
  readonly state: { readonly engineState: Now<Pick<EngineState, 'goal'> | null> };
  readonly elements: {
    readonly canvasSize: Now<CanvasSize>;
    readonly obstacles: Now<readonly Rect[]>;
  };
}

interface Surroundings extends Seen {
  readonly desk: {
    readonly engine: Pick<Engine, 'bounds' | 'focus' | 'select'> & {
      readonly camera: Pick<Engine['camera'], 'include' | 'glideTo'>;
    };
    readonly session: Pick<BoardSession, 'isHidden' | 'view'> | null;
  } | null;
}

/** Brings the notes of a round into view before their text appears. */
export interface NotesAhead {
  readonly areOutOfView: (round: RoundInfo) => boolean;
  readonly show: (round: RoundInfo) => void;
  readonly focusBoard: () => void;
}

/** What says above the board how to go on, once everybody has read. */
const stepsRoom = { width: 600, height: 90 };
/** The gap above the notes, with room for those steps. */
const above = 110;

/** The middle of the smallest area with all of them. */
function middleOf(places: readonly Rect[]): Point {
  const [left, top] = [
    Math.min(...places.map(({ x }) => x)),
    Math.min(...places.map(({ y }) => y)),
  ];
  const [right, bottom] = [
    Math.max(...places.map(({ x, width }) => x + width)),
    Math.max(...places.map(({ y, height }) => y + height)),
  ];
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

/** Whether the person sees all of it. `false` as long as there is no picture. */
export function isPlainlySeen(
  core: Seen,
  rect: Rect | null | undefined,
  covered: readonly Rect[] = core.elements.obstacles.value,
): boolean {
  const view = core.state.engineState.value?.goal;
  const canvas = core.elements.canvasSize.value;
  if (rect === null || rect === undefined || view === undefined) return false;
  return isInPlainView(rectOnCanvas(rect, view, canvas), canvas, covered);
}

/**
 * Knows nothing but what the person sees anyway: the blank sheets, the own notes, and the marked
 * area. Without any of these there is no way to tell where the notes are.
 */
export function notesAhead(core: Surroundings): NotesAhead {
  function sheetsAndOwn(): readonly Id[] {
    const session = core.desk?.session ?? null;
    if (session === null) return [];
    const { view } = session;
    return [...view.ids()].filter(
      (id) => view.get(id)?.kind === 'hidden_sheet' || session.isHidden(id),
    );
  }

  function placesOf({ others, area }: RoundInfo): readonly (Rect | null | undefined)[] {
    if (others === 'sheets') return sheetsAndOwn().map((id) => core.desk?.engine.bounds(id));
    return area.type === 'board' ? [] : [area.rect];
  }

  /** In the middle for whoever sees none of them. For everybody else as little as possible moves. */
  function showSheets(ids: readonly Id[]): void {
    const view = core.state.engineState.value?.goal;
    if (core.desk === null || view === undefined) return;
    const { engine } = core.desk;
    const places = ids.flatMap((id) => engine.bounds(id) ?? []);
    if (places.length === 0) return;
    if (!places.some((rect) => isPlainlySeen(core, rect))) {
      engine.camera.glideTo({ center: middleOf(places), zoom: view.zoom });
    }
    engine.camera.include(ids, above);
  }

  return {
    areOutOfView: (round) => {
      const { canvasSize, obstacles } = core.elements;
      const steps = { x: (canvasSize.value.width - stepsRoom.width) / 2, y: 0, ...stepsRoom };
      const covered = [...obstacles.value, steps];
      return placesOf(round).some((rect) => !isPlainlySeen(core, rect, covered));
    },
    show: ({ others, area }) => {
      // What belongs to a selection would cover some of the notes.
      core.desk?.engine.select([]);
      if (others === 'sheets') showSheets(sheetsAndOwn());
      else if (area.type !== 'board') {
        const view = viewOfRect(area.rect, core.elements.canvasSize.value);
        core.desk?.engine.camera.glideTo(view);
      }
    },
    focusBoard: () => {
      core.desk?.engine.focus();
    },
  };
}
