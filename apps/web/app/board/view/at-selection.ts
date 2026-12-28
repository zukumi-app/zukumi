import type { BoardObject, Id, Operation } from '@zukumi/model';
import { useGridGrip, type GridGrip } from '~/arrange/use-grid-grip';
import { untilLoaded } from '~/loading/retry';
import { personalPads, rowSize } from '~/notes/personal-pads';
import type { BoardCore } from './core';

export interface BoardAtSelectionPart {
  readonly layOutStack: (stack: Id) => Promise<void>;
  readonly sharePad: (pad: BoardObject) => void;
  readonly addAndWrite: (operations: readonly Operation[], object: Id, field?: string) => void;
  readonly gridGrip: GridGrip;
}

/** What the controls at the selection do. */
export function useBoardAtSelection(core: BoardCore): BoardAtSelectionPart {
  const loadStacks = untilLoaded(
    () => import('~/kinds/stack/stack-operations'),
    core.contents.askAgain,
  );

  async function layOutStack(stack: Id): Promise<void> {
    const { layOut } = await loadStacks();
    const view = core.desk?.session?.view;
    if (core.desk === null || view === undefined) return;
    const { engine } = core.desk;
    const { notes, operations } = layOut(stack, view, (size, count) =>
      engine.gridPlaces(size, count),
    );
    core.desk.perform(operations, notes);
    engine.camera.include(notes);
  }

  /** Puts one pad like the selected one on free space for everybody who is here. */
  function sharePad(pad: BoardObject): void {
    const view = core.desk?.session?.view;
    if (core.desk === null || view === undefined || pad.kind !== 'pad') return;
    const present = core.arranging.presentPeople.value;
    const corner = core.desk.engine.freePlace(rowSize(pad, present.length));
    const operations = personalPads(pad, present, {
      corner,
      view,
      newId: () => crypto.randomUUID(),
    });
    const created = operations.map(({ object }) => object);
    core.desk.perform(operations, created);
    core.desk.engine.camera.include(created);
  }

  function addAndWrite(operations: readonly Operation[], object: Id, field = 'text'): void {
    core.desk?.perform(operations, [object]);
    const created = core.desk?.session?.view.get(object);
    if (created !== undefined) core.placing.writeIn(created, field);
  }

  const gridGrip = useGridGrip({ desk: () => core.desk, gesture: core.movable.gesture });

  return { layOutStack, sharePad, addAndWrite, gridGrip };
}
