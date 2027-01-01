/** A part of the text. Positions count as in String.prototype.slice. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** What a part of a program is. A name is that of a function, a property or an option. */
export const codeMarks = ['comment', 'string', 'number', 'keyword', 'name'] as const;
export type CodeMark = (typeof codeMarks)[number];

/** How words look. Code stands in letters that are all equally wide. */
export type Mark = 'bold' | 'italic' | 'strike' | 'code' | CodeMark;

export interface Piece extends TextRange {
  /** All of them together. */
  readonly marks?: readonly Mark[];
}

/** All that people read of a line, or of a cell in a table. */
export type Words = readonly Piece[];

/** A line of a list. */
export interface ListItem {
  /** From 0 to 4. */
  readonly level: number;
  /** A dash or a number, as it was written. Not given for a line that goes on with the item above. */
  readonly sign?: TextRange;
  readonly words: Words;
}

/** Where the words of a column stand. The start is on the left, or on the right in Arabic. */
export type Side = 'start' | 'center' | 'end';

export type Block =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3; readonly words: Words }
  | { readonly type: 'paragraph'; readonly lines: readonly Words[] }
  | { readonly type: 'list'; readonly items: readonly ListItem[] }
  | {
      readonly type: 'table';
      /** The first row is the head. */
      readonly rows: readonly (readonly Words[])[];
      /** One for each column that has been given one, null for any other. */
      readonly sides: readonly (Side | null)[];
    }
  /** Every line with all its spaces. The label stands above them and names the language, if any. */
  | {
      readonly type: 'code';
      readonly label: Words;
      readonly lines: readonly Words[];
      /** The one in which its words were read, if the whole text is a program. */
      readonly language?: Language;
    }
  /** What stands in it has the same meaning as anywhere else. */
  | { readonly type: 'quote'; readonly blocks: readonly Block[] }
  /** A line between what stands above and below it. */
  | { readonly type: 'separator' };

/** What a program can be written in. */
export type Language = 'typescript' | 'json' | 'html' | 'css' | 'sql' | 'python' | 'shell';

/** All that a plugin does. It names parts of the text and never adds any of its own. */
export type Read = (text: string, language?: Language | 'auto') => readonly Block[];
