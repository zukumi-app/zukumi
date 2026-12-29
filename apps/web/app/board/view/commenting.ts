import type { Point, Rect } from '@zukumi/model';
import type { ThreadAnchor } from '@zukumi/model/service';
import type { BoardAction } from '~/commands/command';
import { showNotice } from '~/notice/notices';
import type { BuildingBlock } from '~/insert/building-blocks';
import { ownHabits } from '~/session/habits';
import { currentMe } from '~/session/session';
import { suggestsLevel } from '~/settings/level-hint';
import { openMySpace } from '~/settings/my-space';
import { areaBeside } from '../free-area';
import { useBarFocus } from '../use-bar-focus';
import type { BoardCore } from './core';

export interface BoardCommentsPart {
  readonly commentOrChoose: () => void;
  readonly commentHere: () => void;
  readonly reveal: (anchor: ThreadAnchor) => void;
  readonly tipOf: (anchor: ThreadAnchor) => Point | null;
}

/** Comments on objects and places. */
export function useBoardComments(core: BoardCore): BoardCommentsPart {
  const { props, emit } = core;
  // Comments

  /** With one object selected it is clear what the comment is about. */
  function commentOrChoose(): void {
    if (!props.mayComment) return;
    if (core.objects.selected.value.length === 1) commentHere();
    else core.tools.chooseTool('comment');
  }

  /** Without a pointer: at the selected object, else the one in focus, else in the middle. */
  function commentHere(): void {
    const state = core.state.engineState.value;
    if (state === null) return;
    const object = state.selection.length === 1 ? state.selection[0] : state.focus;
    core.several.cancelTool();
    emit(
      'comment',
      object === undefined || object === null
        ? { type: 'point', at: state.goal.center }
        : { type: 'object', object },
    );
  }

  /** Where the pin of a comment points to, in pixels within the canvas. */
  function tipOf(anchor: ThreadAnchor): Point | null {
    toValue(core.state.revision);
    const view = core.state.engineState.value?.view;
    const rect =
      anchor.type === 'object' ? (core.desk?.engine.bounds(anchor.object) ?? null) : null;
    const corner = rect === null ? null : { x: rect.x + rect.width, y: rect.y };
    const at = anchor.type === 'point' ? anchor.at : corner;
    if (view === undefined || at === null) return null;
    const { width, height } = core.elements.canvasSize.value;
    return {
      x: width / 2 + (at.x - view.center.x) * view.zoom,
      y: height / 2 + (at.y - view.center.y) * view.zoom,
    };
  }

  function reveal(anchor: ThreadAnchor): void {
    core.desk?.engine.camera.ensureVisible(
      anchor.type === 'object' ? anchor.object : { ...anchor.at, width: 0, height: 0 },
    );
  }

  return { commentOrChoose, commentHere, reveal, tipOf };
}

export interface BoardRoomPart {
  readonly barFocus: ReturnType<typeof useBarFocus>;
  readonly holdBar: () => void;
  readonly freeArea: ComputedRef<Rect>;
}

/** The part of the canvas that is not covered. */
export function useBoardRoom(core: BoardCore): BoardRoomPart {
  const freeArea = computed(() => {
    // Measured again whenever something that covers the canvas changes.
    toValue(core.elements.obstacles);
    const frame = core.elements.host.value?.getBoundingClientRect();
    const box = core.elements.panel.value?.getBoundingClientRect();
    const isKnown = frame !== undefined && box !== undefined;
    return areaBeside(
      core.elements.canvasSize.value,
      isKnown
        ? { x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height }
        : null,
    );
  });
  const barFocus = useBarFocus(() => {
    // Whoever is writing goes on where the caret was.
    if (core.writing.writing.object.value !== null) {
      core.writing.writing.refocus();
      return;
    }
    core.desk?.engine.focus();
    core.writing.writing.resume();
  });

  function holdBar(): void {
    core.toolbarPlace.holdToolbar(true);
    barFocus.onFocusin();
  }

  return { barFocus, holdBar, freeArea };
}

export interface BoardPalettePart {
  readonly noticeMoreUsed: () => void;
  readonly actFromPalette: (action: BoardAction) => Promise<void>;
  readonly insertFromPalette: (block: BuildingBlock) => Promise<void>;
  readonly closePalette: () => void;
  readonly closeTemplates: () => void;
}

/** The dialogs over the board. */
export function useBoardPalette(core: BoardCore): BoardPalettePart {
  function closeTemplates(): void {
    core.contents.templates.isOpen.value = false;
    core.desk?.engine.focus();
  }

  function closePalette(): void {
    core.state.isPaletteOpen.value = false;
    core.desk?.engine.focus();
  }

  async function actFromPalette(action: BoardAction): Promise<void> {
    closePalette();
    await nextTick();
    core.act.act(action);
  }

  async function insertFromPalette(block: BuildingBlock): Promise<void> {
    closePalette();
    await nextTick();
    core.inserting.inserting.insert(block);
  }

  /** Suggests a higher level once, when somebody keeps looking behind "More". */
  function noticeMoreUsed(): void {
    if (!suggestsLevel(currentMe.value?.preferences.levelHintShown ?? true, ownHabits)) return;
    core.choices.savePreference({ levelHintShown: true });
    showNotice({
      text: core.tellers.text('levelHint.text'),
      action: {
        label: core.tellers.text('levelHint.show'),
        run: () => {
          openMySpace();
        },
      },
    });
  }

  return { noticeMoreUsed, actFromPalette, insertFromPalette, closePalette, closeTemplates };
}
