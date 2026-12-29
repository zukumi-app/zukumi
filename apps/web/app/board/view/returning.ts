import type { BoardObject, Id, Point } from '@zukumi/model';
import { ApiError } from '~/api/request';
import type { Arrange } from '~/board-file/bring-in';
import { startPlaces, type StartPlaces } from '~/rounds/start-places';
import type { BoardCore } from './core';

export interface BoardReturningPart {
  readonly freeNotePlace: () => Point;
  readonly bringBack: (objects: readonly Id[]) => void;
  readonly showObjects: (objects: Id[]) => void;
  readonly awaited: ShallowRef<readonly Id[]>;
}

/** Brings back what is gone. */
export function useBoardReturning(core: BoardCore): BoardReturningPart {
  function freeNotePlace(): Point {
    return core.desk?.engine.freePlace({ width: 200, height: 200 }) ?? { x: 0, y: 0 };
  }

  function showObjects(objects: Id[]): void {
    core.desk?.engine.select(objects);
    core.desk?.engine.camera.show(objects);
  }

  /** Come back from the server, which alone still knows them. */
  const awaited = shallowRef<readonly Id[]>([]);

  function bringBack(objects: readonly Id[]): void {
    awaited.value = objects;
    core.desk?.perform(
      objects.map((object) => ({ op: 'restore', object })),
      [],
    );
  }

  return { freeNotePlace, bringBack, showObjects, awaited };
}

export interface BoardFilesPart {
  readonly insertFromFile: (coming: Promise<Arrange>) => Promise<void>;
  readonly allObjects: () => BoardObject[];
  readonly placesForRound: () => StartPlaces | null;
}

/** Inserts what comes from a file. */
export function useBoardFiles(core: BoardCore): BoardFilesPart {
  /** Waits for the pictures of a file, then puts its objects on free space. */
  async function insertFromFile(coming: Promise<Arrange>): Promise<void> {
    const opened = core.desk;
    if (opened === null) throw new ApiError('unavailable');
    await opened.prepare(
      coming.then((arrangeAll) => {
        const view = opened.session?.view;
        if (view === undefined || !core.phase.mayEdit.value) throw new ApiError('forbidden');
        const { operations, texts, created } = arrangeAll({
          view,
          freePlace: (size) => opened.engine.freePlace(size),
        });
        opened.perform(operations, created, texts);
        opened.engine.camera.show(created);
      }),
    );
  }

  /** Where a round can take place, `null` until there is a first picture. */
  function placesForRound(): StartPlaces | null {
    const state = core.state.engineState.value;
    const view = core.desk?.session?.view;
    if (state === null || view === undefined) return null;
    return startPlaces(view, state.goal, core.elements.canvasSize.value);
  }

  function allObjects(): BoardObject[] {
    const view = core.desk?.session?.view;
    return view === undefined ? [] : [...view.ids()].flatMap((id) => view.get(id) ?? []);
  }

  return { insertFromFile, allObjects, placesForRound };
}

/** Shows what has come back. */
export function useBoardAwaiting(core: BoardCore): void {
  watch(core.state.revision, () => {
    const view = core.desk?.session?.view;
    const back = core.returning.awaited.value.filter((id) => view?.get(id) !== undefined);
    if (back.length === 0) return;
    core.returning.awaited.value = [];
    core.desk?.engine.select(back);
    // They return to their places. Whoever sees those already keeps the view.
    core.desk?.engine.camera.include(back);
  });
}
