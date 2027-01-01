import { codeMarks, type CodeMark, type Language } from '../plugin.ts';

/** What to look for at every place, in this order. */
type Grammar = Partial<Record<CodeMark, string>>;

const letter = String.raw`[\p{L}\p{N}_$]`;
/** Also what holds the names of tags, attributes and options together. */
const dashed = String.raw`[\p{L}\p{N}_$-]`;
const dotted = String.raw`[\p{L}\p{N}_$:@.-]`;

// Without an end they reach to the end of the line, or of the whole text.
const quoted = String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`;
const remark = String.raw`/\*[^]*?(?:\*/|$)`;
const number = String.raw`\d[\p{L}\p{N}_.]*`;
const call = String.raw`${letter}+(?=\()`;

const anyOf = (words: string): string => `(?:${words.replaceAll(' ', '|')})(?!${letter})`;

const typescriptWords =
  'abstract any as async await boolean break case catch class const continue debugger declare delete do else enum export extends false finally for from function if implements import in infer instanceof interface keyof let namespace never new null number of override private protected public readonly return satisfies static string super switch this throw true try type typeof undefined unknown var void while with yield';
const sqlWords =
  'add all alter and as asc begin between by cascade case check column commit constraint create cross database default delete desc distinct drop else end exists false foreign from full grant group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then true union unique update using values view when where with';
const pythonWords =
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield';
const shellWords =
  'case do done elif else esac export fi for function if in local return then until while';

const typescript: Grammar = {
  comment: `//.*|${remark}`,
  string: String.raw`${quoted}|\x60(?:\\[^]|[^\x60\\])*\x60?`,
  number,
  // Properties and values elsewhere may be called like keywords.
  keyword: String.raw`(?<![^.]\.|-)(?:default|${anyOf(typescriptWords)}(?![:-]))(?!${letter})`,
  name: call,
};
const json: Grammar = {
  comment: `//.*|${remark}`,
  name: String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)`,
  string: quoted,
  number: `-?${number}`,
  keyword: anyOf('true false null'),
};
const html: Grammar = {
  comment: '<!--[^]*?(?:-->|$)',
  string: `(?<==)(?:"[^"]*"?|'[^']*'?)`,
  keyword: `(?<=<[/!]?)${dotted}+`,
  name: `${dotted}+(?==)`,
};
const css: Grammar = {
  comment: remark,
  string: quoted,
  number: String.raw`#[\da-fA-F]{3,8}(?!${dashed})|[-+]?\.?\d[\p{L}\p{N}_.%]*`,
  keyword: `@${dashed}+|!important`,
  name: String.raw`${dashed}+(?=:\s|\()`,
};
const sql: Grammar = {
  comment: `--.*|${remark}`,
  string: `'(?:''|[^'])*'?|"[^"]*"?`,
  number,
  keyword: anyOf(sqlWords),
  name: call,
};
const python: Grammar = {
  comment: '#.*',
  string: `[bfruBFRU]{0,2}(?:"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|${quoted})`,
  number,
  keyword: anyOf(pythonWords),
  name: String.raw`@[\p{L}\p{N}_.]+|${call}`,
};
const shell: Grammar = {
  comment: String.raw`(?<!\S)#.*`,
  string: String.raw`"(?:\\[^]|[^"\\])*"?|'[^']*'?`,
  number: String.raw`\d+(?!${dashed})`,
  keyword: anyOf(shellWords),
  name: String.raw`\$(?:\{[^}\n]*\}?|${letter}+|[@#?*!-])|--?\p{L}${dashed}*`,
};

/** The rest of a word is passed over at once, or long ones would be tried from every letter. */
function patternOf(grammar: Grammar, rest: string, flags = ''): RegExp {
  const groups = Object.entries(grammar).map(([mark, sign]) => `(?<${mark}>${sign})`);
  return new RegExp([...groups, `${rest}+`].join('|'), `gu${flags}`);
}

const patterns: Readonly<Record<Language, RegExp>> = {
  typescript: patternOf(typescript, letter),
  json: patternOf(json, letter),
  html: patternOf(html, dotted),
  css: patternOf(css, dashed),
  sql: patternOf(sql, letter, 'i'),
  python: patternOf(python, letter),
  shell: patternOf(shell, dashed),
};

export interface Sign {
  readonly start: number;
  readonly end: number;
  readonly mark: CodeMark;
}

/** Every word and sign that has a colour of its own. */
export function signsIn(text: string, language: Language): Sign[] {
  return [...text.matchAll(patterns[language])].flatMap(({ 0: found, index, groups = {} }) => {
    const mark = codeMarks.find((each) => groups[each] !== undefined);
    return mark === undefined ? [] : [{ start: index, end: index + found.length, mark }];
  });
}
