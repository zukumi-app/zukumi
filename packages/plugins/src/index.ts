// Public entry of the plugins. Everything outside this package imports from here.
import { read as readCode } from './code/read.ts';
import { read as readMarkdown } from './markdown/read.ts';

/** By the name under which a text asks for them. */
export const readers = { code: readCode, markdown: readMarkdown } as const;
export type {
  Block,
  CodeMark,
  Language,
  ListItem,
  Mark,
  Piece,
  TextRange,
  Words,
} from './plugin.ts';
