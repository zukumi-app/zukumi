import { matchesChord, printingKey, savingKey } from '~/commands/key-chord';
import { isCharacter } from '~/keyboard/early-keys';
import { focusKind, isEmptyField, type Holder } from '~/keyboard/areas';
import type { KeyMute } from '~/keyboard/key-mute';
import { isMac } from '~/keyboard/platform';
import { HeldKey } from '~/keyboard/held-key';
import { actionFor, holdsRoom, type FoundAction, type KeySituation } from '~/keyboard/shortcuts';
import { ReleaseKey } from '~/keyboard/release-key';
import { SpaceKey } from '~/keyboard/space-key';
import { showNotice } from '~/notice/notices';
import { currentMe, ownKeys } from '~/session/session';
import type { Engine, EngineState } from '@zukumi/engine';
import type { BoardObject } from '@zukumi/model';
import type { BoardCore } from './core';
import type { Now } from './types';

export interface BoardKeysPart {
  readonly space: SpaceKey;
  readonly releaseKey: ReleaseKey;
  readonly roomKey: HeldKey;
}

interface HoldingSurroundings {
  readonly desk: RunningDesk;
  readonly writing: { readonly writing: Pick<BoardCore['writing']['writing'], 'insert'> };
}

type RunningDesk = { readonly engine: Pick<Engine, 'run'> } | null;

/** Keys that do something while they are held. */
export function useBoardKeys(
  core: HoldingSurroundings & Pick<BoardCore, 'hasDraggedWithSpace'>,
): BoardKeysPart {
  const releaseKey = new ReleaseKey();
  const roomKey = new HeldKey((on) => {
    core.desk?.engine.run({ type: 'hold_room', on });
  });
  const space = new SpaceKey({
    hold: (on) => {
      core.hasDraggedWithSpace = false;
      core.desk?.engine.run({ type: 'hold_hand', on });
    },
    tap: (extend) => {
      core.desk?.engine.run({ type: extend ? 'extend_focused' : 'toggle_focused' });
    },
    write: () => {
      core.writing.writing.insert(' ');
    },
  });

  return { space, releaseKey, roomKey };
}

export interface BoardKeyPressesPart {
  readonly onNextKey: (event: KeyboardEvent) => void;
  readonly onKeydown: (event: KeyboardEvent) => void;
}

interface PressSurroundings {
  readonly hasDraggedWithSpace: boolean;
  readonly click: { readonly pressed: { value: BoardCore['click']['pressed']['value'] } };
  readonly keys: {
    readonly space: Pick<SpaceKey, 'press' | 'yieldTo'>;
    readonly releaseKey: Pick<ReleaseKey, 'cancel'>;
    readonly roomKey: Pick<HeldKey, 'press'>;
  };
  readonly elements: { readonly host: Now<Holder | null> };
  readonly phase: { readonly ended: Now<unknown> };
  readonly situation: BoardSituationPart;
  readonly keyActions: BoardKeyActionsPart;
  readonly tellers: Pick<BoardCore['tellers'], 'text'>;
  readonly wishes: { readonly mute: Pick<KeyMute, 'swallows'> };
  readonly writing: {
    readonly writing: Pick<BoardCore['writing']['writing'], 'isReady' | 'regainFocus'>;
  };
  readonly connecting: {
    readonly ballot: Pick<BoardCore['connecting']['ballot'], 'press'>;
  };
  readonly offers: Pick<BoardCore['offers'], 'closeOffers'>;
}

/** Whether a key writes something, also as part of an accent or with an input method. */
function isWritten(event: KeyboardEvent): boolean {
  return isCharacter(event, isMac) || event.key === 'Dead' || event.key === 'Process';
}

/** What a key does. */
export function useBoardKeyPresses(core: PressSurroundings): BoardKeyPressesPart {
  /** Before the field hears of the next key, so that nothing overtakes the space. */
  function onNextKey(event: KeyboardEvent): void {
    // Whatever the person does in between ends a double click.
    if (!event.repeat) core.click.pressed.value = null;
    core.keys.space.yieldTo(event.key, event.timeStamp, core.hasDraggedWithSpace);
    // The browser writes the character into the field, and no command may take it.
    if (isWritten(event) && core.writing.writing.regainFocus()) event.stopImmediatePropagation();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!event.repeat) core.keys.releaseKey.cancel();
    const isHandled = event.defaultPrevented;
    const isSaving = keepFromBrowser(event);
    // The message about the end lies over the board, so no key may reach what is below.
    if (core.elements.host.value === null || isHandled || core.phase.ended.value !== null) return;
    const focus = focusKind(event.target, core.elements.host.value);
    if (isTakenAtOnce(event, focus)) return;
    const situation = core.situation.keySituation(event, focus);
    if (holdsRoom(event, situation)) core.keys.roomKey.press(event.code);
    const found = actionFor(event, situation);
    if (found !== null) core.keyActions.actOnKey(event, found);
    // The key has got another command, but people still press it out of habit.
    else if (isSaving && focus !== 'dialog')
      showNotice({ text: core.tellers.text('board.savesItself') });
  }

  /** The browser would save or print the page, which nobody can work with, also in a dialog. */
  function keepFromBrowser(event: KeyboardEvent): boolean {
    const isSaving = matchesChord(savingKey, event, isMac);
    if (isSaving || matchesChord(printingKey, event, isMac)) event.preventDefault();
    return isSaving;
  }

  /** Whether the key means something else than a command. */
  function isTakenAtOnce(event: KeyboardEvent, focus: KeySituation['focus']): boolean {
    if (core.wishes.mute.swallows(event.timeStamp)) {
      event.preventDefault();
      return true;
    }
    // In a field Escape ends the writing first.
    const isLeaving = event.key === 'Escape' && (focus === 'canvas' || focus === 'control');
    if (isLeaving && core.offers.closeOffers()) {
      event.preventDefault();
      return true;
    }
    if (focus !== 'canvas') return false;
    if (event.key === ' ') {
      event.preventDefault();
      core.keys.space.press(event.timeStamp, core.writing.writing.isReady());
      return true;
    }
    const isVote = core.connecting.ballot.press(event);
    if (isVote) event.preventDefault();
    return isVote;
  }

  return { onNextKey, onKeydown };
}

export interface BoardSituationPart {
  readonly keySituation: (event: KeyboardEvent, focus: KeySituation['focus']) => KeySituation;
}

interface SituationSurroundings {
  readonly props: { readonly voting: { readonly isOpen: Now<boolean> } };
  readonly elements: { readonly page: Now<Holder | null> };
  readonly connecting: { readonly connecting: { readonly canFollow: Now<boolean> } };
  readonly objects: { readonly selected: Now<readonly Pick<BoardObject, 'kind'>[]> };
  readonly movable: { readonly movable: Now<readonly unknown[]> };
  readonly state: {
    readonly engineState: Now<Pick<EngineState, 'selection' | 'selectedBy'> | null>;
  };
  readonly phase: { readonly mayEdit: Now<boolean> };
}

/** What a key means here. */
export function useBoardSituation(core: SituationSurroundings): BoardSituationPart {
  const { props } = core;

  function keySituation(event: KeyboardEvent, focus: KeySituation['focus']): KeySituation {
    return {
      isMac,
      focus,
      canFollowFromField: canFollowFromField(event.target),
      typesIntoSelection: typesIntoSelection(),
      singleKeys: currentMe.value?.preferences.singleKeyShortcuts ?? true,
      ownKeys: ownKeys.value,
    };
  }

  function canFollowFromField(target: EventTarget | null): boolean {
    return (
      core.elements.page.value !== null &&
      isEmptyField(target, core.elements.page.value) &&
      core.connecting.connecting.canFollow.value &&
      core.objects.selected.value.every(({ kind }) => kind === 'note' || kind === 'shape')
    );
  }

  function typesIntoSelection(): boolean {
    const state = core.state.engineState.value;
    return (
      core.movable.movable.value.length === 1 &&
      state?.selection.length === 1 &&
      state.selectedBy === 'pointer' &&
      core.phase.mayEdit.value &&
      !props.voting.isOpen.value
    );
  }

  return { keySituation };
}

export interface BoardKeyActionsPart {
  readonly actOnKey: (event: KeyboardEvent, value: FoundAction) => void;
}

interface ActionSurroundings {
  readonly desk: RunningDesk;
  readonly keys: { readonly releaseKey: Pick<ReleaseKey, 'press'> };
  readonly act: Pick<BoardCore['act'], 'act'>;
  readonly areas: BoardCore['areas'];
  readonly exports: Pick<BoardCore['exports'], 'openExport'>;
}

/** Held a little too long, these keys still add or delete only once. */
const actsOnce: ReadonlySet<FoundAction['action']['type']> = new Set(['follow', 'delete']);

/** Carries out what a key means. */
export function useBoardKeyActions(core: ActionSurroundings): BoardKeyActionsPart {
  function actOnKey(event: KeyboardEvent, { action, actsOnRelease }: FoundAction): void {
    if (actsOnRelease) {
      event.preventDefault();
      core.keys.releaseKey.press(event.code, event.timeStamp, () => {
        core.act.act(action);
      });
      return;
    }
    // After the last area the key belongs to the browser.
    if (action.type === 'next_area' && !core.areas.leaveForNextArea()) return;
    if (action.type === 'focus_next' || action.type === 'focus_previous') {
      moveFocus(event, action.type);
      return;
    }
    event.preventDefault();
    if (event.repeat && actsOnce.has(action.type)) return;
    if (action.type === 'export') core.exports.openExport('save', 'last');
    else if (action.type === 'print') core.exports.openExport('print', 'last');
    else core.act.act(action);
  }

  function moveFocus(event: KeyboardEvent, type: 'focus_next' | 'focus_previous'): void {
    // With nothing in focus Tab begins at the top of the page, as everywhere.
    if (event.target === document.body) return;
    // After the last object the key belongs to the browser.
    if (core.desk?.engine.run({ type }) === true) event.preventDefault();
  }

  return { actOnKey };
}
