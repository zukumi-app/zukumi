// Public entry of the engine. Everything outside this package imports from here.
import { Board } from './board/board.ts';
import type { Engine, EngineOptions } from './contract.ts';

export type { View } from './camera/view.ts';
export type {
  Badge,
  CameraControl,
  Command,
  Engine,
  EngineLabels,
  EngineOptions,
  EngineSettings,
  OthersPointers,
  EngineState,
  GestureName,
  GridSession,
  Intent,
  ObjectTemplate,
  Pin,
  RoomSession,
  TextFrame,
  Theme,
  Tool,
  ToolKind,
  WritingSession,
} from './contract.ts';
export type { TableGrid } from './kinds/table.ts';
export type { Figure } from './kinds/kind-view.ts';
export { loadLaterParts, needsLaterParts } from './later/index.ts';
export { loadMinimap } from './minimap/load.ts';
export { loadHyphenate, type Hyphenate, type PictureSlot, type TextLine } from './text/index.ts';

export function createEngine(options: EngineOptions): Engine {
  return new Board(options);
}
