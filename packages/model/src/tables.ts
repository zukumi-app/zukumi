// Has to run before any schema is made.
import './zod-setup.ts';

/** How single cells of a table look. */
export {
  lookOf,
  withLooks,
  type CellLook,
  type CellPlace,
  type ChangedLooks,
} from './kinds/table-looks.ts';
export {
  cellFontSize,
  cellPlace,
  cellsOfLine,
  looksOfNewLine,
  looksWithoutLine,
  sizedCells,
  type TableLine,
} from './kinds/table.ts';
export { type LookMark } from './rich-text.ts';
