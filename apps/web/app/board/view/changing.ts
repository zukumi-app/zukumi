import type { Operation } from '@zukumi/model';
import type { PreferencesPatch } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import { UndoOffer } from '~/notice/undo-offer';
import { currentMe } from '~/session/session';
import { rememberChoice, type ToolChoice } from '~/toolbar/remember-choice';
import type { ToolDefaults } from '~/toolbar/templates';
import type { Desk } from '../desk';
import type { BoardCore } from './core';
import type { Now } from './types';

export interface BoardUndoingPart {
  readonly undoOffer: UndoOffer;
  readonly change: (operations: Operation[]) => void;
  readonly undo: () => void;
  readonly redo: () => void;
}

interface UndoingSurroundings {
  readonly desk: Pick<Desk, 'undo' | 'redo' | 'perform'> | null;
  readonly phase: { readonly mayEdit: Now<boolean> };
  readonly tellers: {
    readonly text: (name: 'common.undo' | 'done.undoNothing' | 'done.redoNothing') => string;
  };
}

/** Changes the board, back and forth. Whoever may not change it now takes nothing back either. */
export function useBoardUndoing(core: UndoingSurroundings): BoardUndoingPart {
  const undoOffer = new UndoOffer(() => core.tellers.text('common.undo'), undo);

  function undo(): void {
    if (!core.phase.mayEdit.value) return;
    if (core.desk?.undo() === false) showNotice({ text: core.tellers.text('done.undoNothing') });
  }

  function redo(): void {
    if (!core.phase.mayEdit.value) return;
    if (core.desk?.redo() === false) showNotice({ text: core.tellers.text('done.redoNothing') });
  }

  function change(operations: Operation[]): void {
    core.desk?.perform(operations);
  }

  return { undoOffer, change, undo, redo };
}

export interface BoardChoicesPart {
  readonly keepChoice: (choice: ToolChoice) => void;
  readonly saveDefaults: (toolDefaults: ToolDefaults) => void;
  readonly savePreference: (patch: PreferencesPatch) => void;
}

/** Keeps what the person has chosen. */
export function useBoardChoices(core: BoardCore): BoardChoicesPart {
  function saveDefaults(toolDefaults: ToolDefaults): void {
    savePreference({ toolDefaults });
  }

  function savePreference(patch: PreferencesPatch): void {
    core.tellers.preferences.change(patch).catch((error: unknown) => {
      showNotice({ text: core.tellers.problemText(error) });
    });
  }

  /** The next object looks like the last one. */
  function keepChoice(choice: ToolChoice): void {
    const current = currentMe.value?.preferences;
    const patch = current === undefined ? null : rememberChoice(current, choice);
    if (patch !== null) savePreference(patch);
  }

  return { keepChoice, saveDefaults, savePreference };
}
