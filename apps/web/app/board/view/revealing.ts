import type { Id } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import { isInPlainView, rectOnCanvas } from '~/rounds/visible-rect';
import type { BoardCore } from './core';

/** Shows what a round has brought. */
export function roundRevealing(core: BoardCore): (changed: ReadonlySet<Id>) => void {
  const { props } = core;

  function isInView(object: Id): boolean {
    const [rect, view] = [core.desk?.engine.bounds(object), core.state.engineState.value?.view];
    if (rect === undefined || rect === null || view === undefined) return false;
    return isInPlainView(
      rectOnCanvas(rect, view, core.elements.canvasSize.value),
      core.elements.canvasSize.value,
      core.elements.obstacles.value,
    );
  }

  /** Whoever moderates sees at once what everybody has written, unless that would interrupt them. */
  function showRevealed(changed: ReadonlySet<Id>): void {
    const notes = [...changed].filter((id) => core.desk?.session?.view.get(id)?.kind === 'note');
    if (notes.length === 0) return;
    const show = (): void => {
      if (!notes.every(isInView)) core.desk?.engine.camera.include(notes);
    };
    // What belongs to a selection would cover some of the notes.
    if (!core.acting.isActing()) core.desk?.engine.select([]);
    if (props.isModerating && !core.acting.isActing()) show();
    else {
      showNotice({
        text: core.tellers.text('rounds.shown', { count: notes.length }),
        action: { label: core.tellers.text('rounds.show'), run: show },
      });
    }
  }

  return showRevealed;
}
