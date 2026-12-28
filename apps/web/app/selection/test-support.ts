import { computed, shallowRef } from 'vue';
import type { ActionSurroundings } from './action-surroundings';

const nothing = (): void => undefined;

/** Everything an action needs from the page, for a board that is not there yet. */
export function surroundingsOf(change: Partial<ActionSurroundings> = {}): ActionSurroundings {
  return {
    desk: () => null,
    host: shallowRef(null),
    engineState: shallowRef(null),
    selected: computed(() => []),
    mayEdit: computed(() => true),
    mayProtect: computed(() => false),
    mayClear: computed(() => true),
    isAssigning: computed(() => true),
    keepsInfo: computed(() => false),
    hiding: computed(() => null),
    own: computed(() => null),
    board: 'board',
    bringPictures: () => Promise.resolve([]),
    placeToPaste: () => undefined,
    pasteFiles: () => true,
    isHidden: () => false,
    hidesNotes: () => false,
    askAgain: () => Promise.reject(new Error('Nobody expects a missing part')),
    ...{ showGrid: nothing, showMeasures: nothing, showInfo: nothing, pasteText: nothing },
    ...{ copyLink: nothing, report: nothing, remove: nothing, clipboardRefused: nothing },
    ...{ askToClear: nothing, askToHide: nothing, askWhoTakesCare: nothing },
    ...change,
  };
}
