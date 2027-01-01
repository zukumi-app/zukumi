import { hasRightToLeft } from '@zukumi/engine/characters';
import {
  limits,
  listLevels,
  shareForSize,
  sizeWithShare,
  type AnyInk,
  type ParagraphAttrs,
  type TextDirection,
} from '@zukumi/model';
import type { Mark, Node } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { nextListedSize, type LargestListed } from '../selection/text-sizes';
import { directionIn, editorMark, editorSchema, inkFrom, listOf } from './editor-schema';

export const switches = ['bold', 'italic', 'underline', 'strike'] as const;
export type Switch = (typeof switches)[number];
export type List = ParagraphAttrs['list'];

export type TextCommand =
  | { readonly type: Switch }
  /** `null` goes back to the colour of the whole text. */
  | { readonly type: 'color'; readonly color: AnyInk | null }
  /** Size of the characters as a share of that of the whole text, `null` for the same. */
  | { readonly type: 'share'; readonly share: number | null }
  /** Each size goes to its next one, for characters that have several. */
  | {
      readonly type: 'step';
      readonly by: 1 | -1;
      readonly textSize: number;
      readonly largest: LargestListed;
    }
  | { readonly type: 'link'; readonly href: string | null }
  /** Ends the list if all the lines belong to one of this type already. */
  | { readonly type: 'list'; readonly list: List }
  /** `null` leaves it to the first letter of each line. */
  | { readonly type: 'direction'; readonly direction: TextDirection | null }
  | { readonly type: 'indent' | 'outdent' | 'tick' };

/** What the marked text has in common, or all of it while nothing is marked. */
export interface TextLook {
  readonly switches: readonly Switch[];
  /** `undefined` for several. */
  readonly color: AnyInk | null | undefined;
  /** Of the size of the whole text. `undefined` for several. */
  readonly share: number | null | undefined;
  readonly link: string | null;
  readonly list: List | null | undefined;
  readonly direction: TextDirection | null | undefined;
  /** Whether some of it runs from right to left, or somebody has chosen a direction. */
  readonly asksForDirection: boolean;
}

export function lookOf(state: EditorState): TextLook {
  const { doc, selection } = state;
  const { $from, from, to, empty } = selection;
  const reach = reachOf(state);
  const texts: (readonly Mark[])[] = [];
  doc.nodesBetween(reach.from, reach.to, (node) => {
    if (node.isText) texts.push(node.marks);
  });
  const looks = texts.length === 0 ? [nextMarks(state)] : texts;
  const lines = linesIn(doc, from, to);
  return {
    switches: switches.filter((name) => looks.every((marks) => has(marks, name))),
    color: common(looks.map(inkIn)),
    share: common(looks.map(shareIn)),
    link: empty
      ? (linkAt($from.parent, $from.parentOffset)?.href ?? null)
      : (common(looks.map((marks) => valueOf(marks, 'link', 'href'))) ?? null),
    list: common(lines.map(({ line }) => listOf(line)?.list ?? null)),
    direction: common(lines.map(({ line }) => directionIn(line))),
    asksForDirection:
      hasRightToLeft(doc.textContent) || doc.children.some((line) => directionIn(line) !== null),
  };
}

/** The look of the next character. */
function nextMarks({ selection, storedMarks }: EditorState): readonly Mark[] {
  return storedMarks ?? selection.$from.marks();
}

function isSwitch(command: TextCommand): command is Extract<TextCommand, { type: Switch }> {
  return switches.some((name) => name === command.type);
}

/** They count for whole lines, however little of them is marked. */
const forLines = ['list', 'direction', 'indent', 'outdent', 'tick'] as const;
type LineCommand = Extract<TextCommand, { type: (typeof forLines)[number] }>;

function isForLines(command: TextCommand): command is LineCommand {
  return forLines.some((name) => name === command.type);
}

/** `null` if there is nothing to do. */
export function commanded(state: EditorState, command: TextCommand): Transaction | null {
  if (isSwitch(command)) return switched(state, command.type);
  if (isForLines(command)) return commandedLines(state, command);
  switch (command.type) {
    case 'color':
      return colored(state, command.color);
    case 'share':
      return sized(state, command.share);
    case 'step':
      return stepped(state, command);
    case 'link':
      return linked(state, command.href);
  }
}

function commandedLines(state: EditorState, command: LineCommand): Transaction | null {
  switch (command.type) {
    case 'list':
      return listed(state, command.list);
    case 'direction':
      return directed(state, command.direction);
    case 'indent':
      return indented(state, 1);
    case 'outdent':
      return indented(state, -1);
    case 'tick':
      return ticked(state);
  }
}

function listed({ tr, selection, doc }: EditorState, list: List): Transaction {
  const lines = linesIn(doc, selection.from, selection.to);
  const isEnding = lines.every(({ line }) => listOf(line)?.list === list);
  for (const { at, line } of lines) {
    const own = listOf(line);
    // Whoever adds lines to a list keeps the ticks that are there.
    const going = own?.list === list ? own : { list, level: own?.level ?? 0 };
    setList(tr, at, isEnding ? null : going);
  }
  return tr;
}

function directed(
  { tr, selection, doc }: EditorState,
  direction: TextDirection | null,
): Transaction {
  for (const { at } of linesIn(doc, selection.from, selection.to)) {
    tr.setNodeAttribute(at, 'direction', direction);
  }
  return tr;
}

function indented({ tr, selection, doc }: EditorState, step: 1 | -1): Transaction | null {
  for (const { at, line } of linesIn(doc, selection.from, selection.to)) {
    const own = listOf(line);
    if (own === null) continue;
    const level = Math.min(own.level + step, listLevels - 1);
    setList(tr, at, level < 0 ? null : { ...own, level });
  }
  return tr.docChanged ? tr : null;
}

function ticked({ tr, selection, doc }: EditorState): Transaction | null {
  const items = linesIn(doc, selection.from, selection.to).filter(
    ({ line }) => listOf(line)?.list === 'check',
  );
  const checked = !items.every(({ line }) => listOf(line)?.checked === true);
  for (const { at } of items) tr.setNodeAttribute(at, 'checked', checked);
  return items.length === 0 ? null : tr;
}

/** Whether the caret stands in a list, where some keys have a meaning of their own. */
export function isInList({ selection }: EditorState): boolean {
  return listOf(selection.$from.parent) !== null;
}

/** A new line goes on with the look and the list. An empty item ends its list, level by level. */
export function splitLine(state: EditorState): Transaction {
  const { tr, selection, storedMarks } = state;
  const { $from, from, empty } = selection;
  const list = listOf($from.parent);
  if (empty && list !== null && $from.parent.content.size === 0) {
    return commanded(state, { type: 'outdent' }) ?? tr;
  }
  const marks = storedMarks ?? $from.marks();
  tr.deleteSelection().split(from);
  if (list?.checked === true) {
    // The tick stays with the words.
    const isAhead = $from.parentOffset === 0;
    tr.setNodeAttribute(isAhead ? $from.before() : from + 1, 'checked', false);
  }
  return tr.ensureMarks(marks).scrollIntoView();
}

/**
 * Takes away what is marked, `null` if nothing is. What is written next looks like it. Browsers miss
 * the deletion or the new character when the marked text consists of several elements.
 */
export function deleteMarked({ tr, selection, storedMarks }: EditorState): Transaction | null {
  const { $from, $to, empty } = selection;
  if (empty) return null;
  const marks = storedMarks ?? $from.marksAcross($to);
  tr.deleteSelection();
  return (marks === null ? tr : tr.ensureMarks(marks)).scrollIntoView();
}

/** More than anybody composes at once. */
const longestComposition = 100;

/**
 * The same ahead of a key that is about to write. Where that may have no room, what is marked stays
 * until it is replaced in one step, so that it is not lost alone.
 */
export function deleteAhead(state: EditorState, key: string): Transaction | null {
  const { doc, selection } = state;
  const isComposed = key === 'Dead' || key === 'Process';
  const coming = isComposed ? longestComposition : key.length;
  const marked = doc.textBetween(selection.from, selection.to, '\n').length;
  const length = lengthOf(doc) - marked + coming;
  return length > limits.textCharactersWhileWriting ? null : deleteMarked(state);
}

/** Line breaks count, as they do on the server. */
export function lengthOf(doc: Node): number {
  return doc.textBetween(0, doc.content.size, '\n').length;
}

/** The character behind the caret, `null` at the end of a line. Emoji of several parts count as one. */
export function deleteNext({ tr, selection }: EditorState): Transaction | null {
  const { $from, from, empty } = selection;
  const rest = $from.parent.textContent.slice($from.parentOffset);
  const [next] = new Intl.Segmenter().segment(rest);
  if (!empty || next === undefined) return null;
  return tr.delete(from, from + next.segment.length).scrollIntoView();
}

/** `null` unless the caret stands ahead of the first character of an item. */
export function leaveList({ tr, selection }: EditorState): Transaction | null {
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset > 0 || listOf($from.parent) === null) return null;
  setList(tr, $from.before(), null);
  return tr;
}

export function setList(tr: Transaction, at: number, list: ParagraphAttrs | null): void {
  const wanted = { list: null, level: 0, checked: false, ...list };
  for (const [name, value] of Object.entries(wanted)) {
    if (tr.doc.nodeAt(at)?.attrs[name] !== value) tr.setNodeAttribute(at, name, value);
  }
}

/** Text that only partly has the look gets all of it first. */
function switched(state: EditorState, name: Switch): Transaction {
  const isOn = lookOf(state).switches.includes(name);
  return withMark(state, name, isOn ? null : editorSchema.marks[name].create());
}

function colored(state: EditorState, color: AnyInk | null): Transaction {
  const mark = color === null ? null : editorMark({ type: 'color', attrs: { color } });
  return withMark(state, 'color', mark);
}

function sized(state: EditorState, share: number | null): Transaction {
  const mark = share === null ? null : editorMark({ type: 'size', attrs: { share } });
  return withMark(state, 'size', mark);
}

function stepped(
  state: EditorState,
  { by, textSize, largest }: Extract<TextCommand, { type: 'step' }>,
): Transaction {
  const { tr, doc } = state;
  const { from, to } = reachOf(state);
  doc.nodesBetween(from, to, (node, at) => {
    if (!node.isText) return;
    const size = Math.round(sizeWithShare(textSize, shareIn(node.marks)));
    const next = nextListedSize(size, by, largest);
    if (next === null) return;
    const [start, end] = [Math.max(from, at), Math.min(to, at + node.nodeSize)];
    const attrs = { share: shareForSize(next, textSize) };
    if (next === textSize) tr.removeMark(start, end, editorSchema.marks.size);
    else tr.addMark(start, end, editorMark({ type: 'size', attrs }));
  });
  return tr;
}

/** What a look counts for: the marked characters, or all of them while none are marked. */
function reachOf({ doc, selection }: EditorState): { readonly from: number; readonly to: number } {
  return selection.empty ? { from: 0, to: doc.content.size } : selection;
}

/** Without marked text it also counts for what is written next. `null` takes the mark away. */
function withMark(
  state: EditorState,
  name: Switch | 'color' | 'size',
  mark: Mark | null,
): Transaction {
  const { tr, selection } = state;
  const type = editorSchema.marks[name];
  const { from, to } = reachOf(state);
  if (mark === null) tr.removeMark(from, to, type);
  else tr.addMark(from, to, mark);
  if (!selection.empty) return tr;
  const next = nextMarks(state);
  return tr.setStoredMarks(mark === null ? type.removeFromSet(next) : mark.addToSet(next));
}

/** Without marked text it changes the link around the caret, or writes the address. */
function linked(state: EditorState, href: string | null): Transaction {
  const { tr, selection } = state;
  const { $from, empty } = selection;
  const around = empty ? linkAt($from.parent, $from.parentOffset) : null;
  const start = $from.start();
  const from = around === null ? selection.from : start + around.from;
  const to = around === null ? selection.to : start + around.to;
  const { link } = editorSchema.marks;
  if (href === null) return tr.removeMark(from, to, link);
  return from < to ? tr.addMark(from, to, link.create({ href })) : addressWritten(state, href);
}

/** The address as text of its own that leads there, whatever stands beside it. */
export function addressWritten(
  { tr, selection: { from } }: EditorState,
  href: string,
): Transaction {
  tr.insertText(href.replace(/^mailto:/, ''), from);
  const end = tr.selection.to;
  const mark = editorSchema.marks.link.create({ href });
  return tr.addMark(from, end, mark).setSelection(TextSelection.create(tr.doc, end));
}

interface Link {
  readonly href: string;
  readonly from: number;
  to: number;
}

/** The whole link at a place in a line, also if parts of it look different. */
function linkAt(line: Node, offset: number): Link | null {
  const links: Link[] = [];
  line.forEach((node, from) => {
    const href = valueOf(node.marks, 'link', 'href');
    const last = links.at(-1);
    if (last?.href === href && last.to === from) last.to += node.nodeSize;
    else if (href !== null) links.push({ href, from, to: from + node.nodeSize });
  });
  return links.find(({ from, to }) => from <= offset && offset <= to) ?? null;
}

function linesIn(doc: Node, from: number, to: number): { at: number; line: Node }[] {
  const lines: { at: number; line: Node }[] = [];
  doc.nodesBetween(from, to, (line, at) => {
    if (line.isTextblock) lines.push({ at, line });
    return !line.isTextblock;
  });
  return lines;
}

function valueOf(marks: readonly Mark[], name: string, value: string): string | null {
  const mark = marks.find(({ type }) => type.name === name);
  return mark === undefined ? null : String(mark.attrs[value]);
}

function inkIn(marks: readonly Mark[]): AnyInk | null {
  return inkFrom(valueOf(marks, 'color', 'color'));
}

function shareIn(marks: readonly Mark[]): number | null {
  const share = valueOf(marks, 'size', 'share');
  return share === null ? null : Number(share);
}

function has(marks: readonly Mark[], name: string): boolean {
  return marks.some(({ type }) => type.name === name);
}

function common<T>(values: readonly T[]): T | undefined {
  const [first] = values;
  return values.every((value) => value === first) ? first : undefined;
}
