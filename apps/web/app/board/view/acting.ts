import { type Point, type ShapeVariant, type Side, hasName } from '@zukumi/model';
import type { BoardAction } from '~/commands/command';
import { connectorBar, swappedTips } from '~/connectors/connector-bar';
import { ofKind } from '~/selection/properties';
import type { ArrangeMode } from '~/notes/use-arranging';
import { currentMe } from '~/session/session';
import type { ActionTool, EditCommand, BoardCommand, ViewCommand } from '~/board/view/types';
import type { BoardCore } from './core';

export interface BoardFocusedPart {
  readonly menuPlace: () => Point;
  readonly nudge: (value: Extract<BoardAction, { type: 'nudge' }>) => void;
  readonly follow: (side: Side) => void;
  readonly selectFocused: () => void;
}

/** What the keyboard acts on. */
export function useBoardFocused(core: BoardCore): BoardFocusedPart {
  /** The menu is about the object in focus as long as nothing is selected. */
  function selectFocused(): void {
    const { focus = null, selection = [] } = core.state.engineState.value ?? {};
    // A focus that has just moved is known to the page before the canvas has reported it.
    const focused = document.activeElement?.getAttribute('data-object') ?? focus;
    if (focused !== null && selection.length === 0) core.desk?.engine.select([focused]);
  }

  /** Where a menu opened with the keyboard appears. */
  function menuPlace(): Point {
    const bounds = core.state.engineState.value?.selectionBounds;
    if (bounds !== null && bounds !== undefined)
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    return {
      x: core.elements.canvasSize.value.width / 2,
      y: core.elements.canvasSize.value.height / 2,
    };
  }

  /** The step of the person counts for objects, the view moves by its own. */
  function nudge({ type, dx, dy }: Extract<BoardAction, { type: 'nudge' }>): void {
    const step =
      core.objects.selected.value.length > 0 ? (currentMe.value?.preferences.nudgeStep ?? 1) : 1;
    core.desk?.engine.run({ type, dx: dx * step, dy: dy * step });
  }

  function follow(side: Side): void {
    if (!core.connecting.connecting.canFollow.value) return;
    core.writing.writing.end();
    core.connecting.connecting.follow(side);
  }

  return { menuPlace, nudge, follow, selectFocused };
}

export interface BoardActPart {
  readonly act: (action: BoardAction) => void;
}

/** Everything a command can do on the board. */
export function useBoardAct(core: BoardCore): BoardActPart {
  function act(action: BoardAction): void {
    // The menu may have been opened from the list.
    if (core.state.menu.value === null) core.isActingInOutline = false;
    if (core.desk === null) return;
    if (hasName(core.boardActions.boardActions, action.type))
      core.boardActions.boardActions[action.type]();
    else if (action.type === 'tool') actWithTool(action.tool);
    else if (action.type === 'shape') actWithShape(action.variant);
    else if (action.type === 'pen') actWithPen(action.pen);
    else if (action.type === 'nudge') core.focused.nudge(action);
    else if (action.type === 'follow') core.focused.follow(action.side);
    else core.actions.objectActions.act(action.type);
  }

  function actWithShape(variant: ShapeVariant): void {
    if (core.phase.mayEdit.value) core.tools.chooseShape(variant);
  }

  function actWithPen(pen: 'marker' | 'eraser'): void {
    if (core.phase.mayEdit.value) core.tools.choosePen(pen);
  }

  function actWithTool(tool: ActionTool): void {
    if (tool === 'comment') core.comments.commentOrChoose();
    else if (tool === 'laser') core.pointing.toggleLaser();
    else if (core.phase.mayEdit.value || tool === 'select' || tool === 'hand') takeTool(tool);
  }

  function takeTool(tool: Exclude<ActionTool, 'comment' | 'laser'>): void {
    if (tool === 'stroke') core.tools.choosePen('pen');
    else core.tools.chooseTool(tool);
  }

  return { act };
}

export interface BoardStepsPart {
  readonly openFocused: () => void;
  readonly cancel: () => void;
  readonly reverse: () => void;
  readonly startMoving: () => void;
  readonly makeRoom: () => void;
  readonly arrangeIfPossible: (mode: ArrangeMode) => void;
}

/** The commands with more than one step. */
export function useBoardSteps(core: BoardCore): BoardStepsPart {
  function openFocused(): void {
    if (core.state.engineState.value?.tool === 'comment') core.comments.commentHere();
    else if (core.state.engineState.value?.tool === 'room') makeRoom();
    else core.desk?.engine.run({ type: 'open_focused' });
  }

  function cancel(): void {
    // Whoever takes back writing before the field has opened keeps the object selected.
    if (core.writing.writing.takeBack()) return;
    if (core.models.isSearchOpen.value) core.searchPanel.closeSearch();
    else if (core.assigning.heldPerson.value !== null) core.holding.letGo();
    else if (
      core.state.isSelectingSeveral.value &&
      core.state.engineState.value?.gesture === 'none'
    )
      core.several.selectSeveral(false);
    else core.desk?.engine.run({ type: 'cancel' });
  }

  function reverse(): void {
    const bar = connectorBar(ofKind(core.movable.movable.value, 'connector'));
    if (!core.phase.mayEdit.value || !bar.canSwap) return;
    core.actions.objectActions.act('reverse');
    core.choices.keepChoice({ tool: 'connector', look: swappedTips(bar) });
  }

  function startMoving(): void {
    core.places.explainAnchored();
    core.state.isMoving.value = core.movable.placeable.value.length > 0;
  }

  function makeRoom(): void {
    if (!core.phase.mayEdit.value) return;
    core.tools.chooseTool('select');
    core.movable.room.start();
  }

  function arrangeIfPossible(mode: ArrangeMode): void {
    if (core.arranging.arranging.canArrange.value) core.goals.arrange(mode);
  }

  return { openFocused, cancel, reverse, startMoving, makeRoom, arrangeIfPossible };
}

export interface BoardViewActionsPart {
  readonly viewActions: Record<ViewCommand, () => void>;
}

/** Commands for what the person sees. */
export function useBoardViewActions(core: BoardCore): BoardViewActionsPart {
  const zoomStep = 1.35;
  const viewActions = {
    zoom_in: () => {
      core.desk?.engine.camera.zoomBy(zoomStep);
    },
    zoom_out: () => {
      core.desk?.engine.camera.zoomBy(1 / zoomStep);
    },
    zoom_reset: () => {
      core.desk?.engine.camera.resetZoom();
    },
    show_all: () => {
      core.desk?.engine.camera.show('all');
    },
    show_selection: () => {
      core.desk?.engine.camera.show('selection');
    },
    frames: () => {
      core.models.isFrameListOpen.value = !core.models.isFrameListOpen.value;
    },
    outline: () => {
      core.models.isOutlineOpen.value = !core.models.isOutlineOpen.value;
    },
    map: () => {
      core.state.isMapOpen.value = !core.state.isMapOpen.value;
    },
    pointers: () => {
      core.tellers.otherPointers.toggle();
    },
    help: () => {
      core.models.isHelpOpen.value = true;
    },
    palette: () => {
      core.state.isPaletteOpen.value = true;
    },
    search: () => {
      core.searchPanel.openSearch();
    },
    next_area: () => undefined,
  };

  return { viewActions };
}

export interface BoardEditActionsPart {
  readonly editActions: Record<EditCommand, () => void>;
}

/** Commands that change something or lead from object to object. */
export function useBoardEditActions(core: BoardCore): BoardEditActionsPart {
  const editActions = {
    undo: () => {
      core.undoing.undo();
    },
    redo: () => {
      core.undoing.redo();
    },
    open: core.steps.openFocused,
    cancel: core.steps.cancel,
    delete: () => {
      core.removing.remove();
    },
    reverse: core.steps.reverse,
    select_all: () => {
      core.desk?.engine.run({ type: 'select_all' });
    },
    focus_next: () => {
      core.desk?.engine.run({ type: 'focus_next' });
    },
    focus_previous: () => {
      core.desk?.engine.run({ type: 'focus_previous' });
    },
    menu: () => {
      core.focused.selectFocused();
      core.state.menu.value = core.focused.menuPlace();
    },
  };

  return { editActions };
}

export interface BoardBoardActionsPart {
  readonly boardActions: Record<BoardCommand, () => void>;
}

/** Commands for the objects. */
export function useBoardBoardActions(core: BoardCore): BoardBoardActionsPart {
  const { emit } = core;
  const boardActions = {
    ...core.viewActions.viewActions,
    ...core.editActions.editActions,
    move: core.steps.startMoving,
    connect: () => {
      core.connecting.connecting.connect();
    },
    make_room: core.steps.makeRoom,
    sort: () => {
      core.steps.arrangeIfPossible('sort');
    },
    deal: () => {
      core.steps.arrangeIfPossible('deal');
    },
    templates: () => {
      core.contents.templates.isOpen.value = true;
    },
    hidden_writing: () => {
      emit('hide');
    },
    export: () => {
      core.exports.openExport('save', 'selection');
    },
    print: () => {
      core.exports.openExport('print', 'selection');
    },
    several: () => {
      core.several.selectSeveral(!core.state.isSelectingSeveral.value);
    },
  };

  return { boardActions };
}
