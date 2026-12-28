import type { Id } from '@zukumi/model';
import type { BoardAction } from '~/commands/command';
import { untilLoaded } from '~/loading/retry';
import { isHiding } from '~/rounds/use-open-objects';
import { templatesFrom } from '~/toolbar/templates';
import type { BoardCore } from './core';

export interface BoardListingPart {
  readonly visibleOrder: ComputedRef<readonly Id[]>;
  readonly selectInOutline: (objects: Id[]) => void;
  readonly actInOutline: (action: BoardAction) => void;
  readonly showFrame: (frame: Id) => void;
  readonly closeFrameList: () => void;
}

/** What somebody does in the board as a list, and in the list of frames. */
export function useBoardListing(core: BoardCore): BoardListingPart {
  const { props } = core;

  function actInOutline(action: BoardAction): void {
    core.act.act(action);
    core.isActingInOutline = true;
    // A comment begins with the focus on the canvas, but closing it leads back to where it is now.
    if (action.type === 'tool') core.places.returnFocus();
  }

  function selectInOutline(objects: Id[]): void {
    core.writing.writing.end();
    core.desk?.engine.select(objects);
    const last = objects.at(-1);
    if (last !== undefined) core.desk?.engine.camera.ensureVisible(last);
  }

  /** What can be seen on the board now, which during a presentation is only the slide. */
  const visibleOrder = computed<readonly Id[]>(() => {
    toValue(core.state.revision);
    toValue(() => props.slide);
    return core.desk?.engine.readingOrder() ?? [];
  });

  function showFrame(frame: Id): void {
    core.desk?.engine.camera.show([frame]);
    core.desk?.engine.select([frame]);
  }

  function closeFrameList(): void {
    core.models.isFrameListOpen.value = false;
    core.desk?.engine.focus();
  }

  return { visibleOrder, selectInOutline, actInOutline, showFrame, closeFrameList };
}

export interface BoardOutlineAddingPart {
  readonly addInOutline: (
    kind: 'note' | 'text' | 'shape' | 'frame',
    holder: Id | null,
  ) => Promise<void>;
}

/** Adds objects out of the list. */
export function useBoardOutlineAdding(core: BoardCore): BoardOutlineAddingPart {
  const { props } = core;
  const loadCreation = untilLoaded(
    () => Promise.all([import('~/selection/into-frame'), import('~/insert/object-creation')]),
    core.contents.askAgain,
  );

  /** Puts a new object into the frame, or on free space without one, and opens its text. */
  async function addInOutline(
    kind: 'note' | 'text' | 'shape' | 'frame',
    holder: Id | null,
  ): Promise<void> {
    const [{ creationIn }, { creationOf }] = await loadCreation();
    const places = core.places.boardPlaces(kind === 'note' && isHiding(props.round));
    if (core.desk === null || places === null || !core.phase.mayEdit.value) return;
    const { engine } = core.desk;
    const template = templatesFrom(core.connection.requiredDefaults())[kind];
    const id = crypto.randomUUID();
    const frame = holder === null ? undefined : places.view.get(holder);
    core.desk.perform(
      frame?.kind === 'frame' && kind !== 'frame'
        ? creationIn(frame, template, id, places)
        : [
            creationOf(template, id, (size) => engine.freePlace(size, kind), {
              view: places.view,
              measure: (object) => engine.sizeOf(object),
            }),
          ],
      [id],
    );
    engine.camera.ensureVisible(id);
    await core.outline.outlinePanel.value?.write(id);
  }

  return { addInOutline };
}
