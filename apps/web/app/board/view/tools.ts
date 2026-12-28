import type { ObjectTemplate, Tool, ToolKind } from '@zukumi/engine';
import type { BoardObject, ShapeVariant } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import type { BoardCore } from './core';

export interface BoardToolsPart {
  readonly chooseTool: (tool: Tool, keep?: boolean) => void;
  readonly chooseShape: (variant: ShapeVariant) => void;
  readonly choosePen: (pen: 'pen' | 'marker' | 'eraser') => void;
  readonly placeShape: (variant: ShapeVariant) => void;
}

/** Chooses tools. */
export function useBoardTools(core: BoardCore): BoardToolsPart {
  function chooseShape(variant: ShapeVariant): void {
    const state = core.state.engineState.value;
    core.choices.keepChoice({ tool: 'shape', look: { variant } });
    chooseTool('shape', state?.tool === 'shape' && state.toolKept);
    core.state.isShapePickerOpen.value = false;
    core.desk?.engine.focus();
  }

  function choosePen(pen: 'pen' | 'marker' | 'eraser'): void {
    if (pen === 'eraser') {
      chooseTool('eraser');
      return;
    }
    const current = core.connection.requiredDefaults();
    if (current.stroke.tool !== pen) {
      core.choices.saveDefaults({ ...current, stroke: { ...current.stroke, tool: pen } });
    }
    chooseTool('stroke');
  }

  function placeShape(variant: ShapeVariant): void {
    core.choices.keepChoice({ tool: 'shape', look: { variant } });
    core.placing.placeAtCenter('shape');
  }

  /** A tool needs the whole canvas, including the place of the writing field. */
  function chooseTool(tool: Tool, keep = false): void {
    if (tool !== 'select') {
      core.writing.writing.end();
      core.several.selectSeveral(false);
    }
    core.figures.placing.value?.letGo();
    core.desk?.engine.setTool(tool, keep);
    core.state.isShapePickerOpen.value = tool === 'shape';
    core.inserting.inserting.menu.value = null;
  }

  return { chooseTool, chooseShape, choosePen, placeShape };
}

export interface BoardPointingPart {
  readonly letGoOfNote: () => void;
  readonly toggleLaser: () => void;
  readonly chooseFromToolbar: (tool: Tool, keep: boolean) => void;
  readonly toggleInserting: () => void;
}

/** Tools that only point, and the choice of the toolbar. */
export function useBoardPointing(core: BoardCore): BoardPointingPart {
  const { props } = core;
  const { chooseTool } = core.tools;

  /** Whoever clicks on a note after a phase for writing wants that note, for example to vote for it. */
  function letGoOfNote(): void {
    if (core.state.engineState.value?.tool === 'note') chooseTool('select');
  }

  /** Nobody would see it without the pointer of the person. */
  function chooseLaser(): void {
    if (props.incognito !== null) return;
    if (core.pointers.pointers.value.showOwn) chooseTool('laser');
    else {
      showNotice({
        text: core.tellers.text('laser.unseen'),
        action: {
          label: core.tellers.text('laser.showPointer'),
          run: () => {
            core.choices.savePreference({ showOwnPointer: true });
          },
        },
      });
    }
  }

  function toggleLaser(): void {
    if (core.state.engineState.value?.tool === 'laser') chooseTool('select');
    else chooseLaser();
  }

  function chooseFromToolbar(tool: Tool, keep: boolean): void {
    if (tool === 'laser') chooseLaser();
    else chooseTool(tool, keep);
  }

  function toggleInserting(): void {
    const willOpen = core.inserting.inserting.menu.value === null;
    chooseTool('select');
    core.inserting.inserting.menu.value = willOpen ? 'blocks' : null;
  }

  return { letGoOfNote, toggleLaser, chooseFromToolbar, toggleInserting };
}

export interface BoardSeveralPart {
  readonly selectSeveral: (on: boolean) => void;
  readonly cancelTool: () => void;
  readonly endSeveral: () => void;
  readonly dragFromToolbar: (template: ObjectTemplate, event: PointerEvent) => void;
}

/** Selecting one object after the other. */
export function useBoardSeveral(core: BoardCore): BoardSeveralPart {
  function selectSeveral(on: boolean): void {
    if (on) core.tools.chooseTool('select');
    core.state.isSelectingSeveral.value = on;
    core.desk?.engine.run({ type: 'multi_select', on });
  }

  function endSeveral(): void {
    selectSeveral(false);
    core.desk?.engine.focus();
  }

  function cancelTool(): void {
    core.tools.chooseTool('select');
    core.desk?.engine.focus();
  }

  function dragFromToolbar(template: ObjectTemplate, event: PointerEvent): void {
    core.writing.writing.end();
    core.desk?.engine.beginPlacing(template, event);
    core.state.isShapePickerOpen.value = false;
    if (template.kind !== 'shape') return;
    core.choices.keepChoice({ tool: 'shape', look: { variant: template.props.variant } });
  }

  return { selectSeveral, cancelTool, endSeveral, dragFromToolbar };
}

export interface BoardPlacingPart {
  readonly writeIn: (object: BoardObject, field: string) => void;
  readonly placeAtCenter: (kind: ToolKind) => void;
}

/** Puts objects on the board. */
export function useBoardPlacing(core: BoardCore): BoardPlacingPart {
  function writeIn(object: BoardObject, field: string): void {
    core.writing.writing.write({ type: 'write', object, field, draft: false, caret: 'end' });
  }

  function placeAtCenter(kind: ToolKind): void {
    if (kind === 'connector') {
      core.tools.chooseTool('select');
      core.connecting.connecting.connect();
      return;
    }
    core.tools.chooseTool(kind);
    core.desk?.engine.run({ type: 'place_at_center' });
    core.state.isShapePickerOpen.value = false;
  }

  return { writeIn, placeAtCenter };
}
