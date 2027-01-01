import { plainText, type RichText } from '@zukumi/model';
import { readRichText } from '@zukumi/model/text';
import * as Y from 'yjs';
import {
  looksBetween,
  runsBetween,
  runsOf,
  type ChangedLook,
  type LookChange,
  type Run,
} from './text-looks';

/** Marks changes the person makes in the field. */
export const typing = Symbol('typing');

/** The characters somebody has written over, which can be more than those that differ. */
export interface Replaced {
  readonly at: number;
  readonly removed: number;
}

export interface TextChange extends Replaced {
  readonly inserted: string;
}

/**
 * Characters of a field, one after the other. A line break is a character like any other, so that
 * people who split and join lines at the same time never take away what someone else is writing.
 * Older texts have paragraphs of their own. The gap between two of them counts as a line break.
 */
export function textOf(fragment: Y.XmlFragment): string {
  return paragraphsOf(fragment).map(contentOf).join('\n');
}

/**
 * Makes the shared text equal to the content. Touches only what differs or was written over, so that
 * nothing new hangs on an old character that someone else may delete.
 */
export function writeContent(
  fragment: Y.XmlFragment,
  content: RichText,
  caret?: number,
  replaced: Replaced | null = null,
): void {
  const { doc } = fragment;
  if (doc === null) return;
  const [before, after] = [textOf(fragment), plainText(content)];
  const within = replaced === null ? null : changeWithin(before, after, replaced);
  const { at, removed, inserted } = within ?? changeBetween(before, after, caret);
  const runs = runsOf(content);
  remove(fragment, at, removed);
  let index = at;
  for (const run of runsBetween(runs, at, at + inserted.length)) {
    insert(fragment, index, run);
    index += run.characters.length;
  }
  for (const change of looksBetween(runsOf(readRichText(doc)), runs)) setLook(fragment, change);
}

/**
 * Joins the lines of a title. Every break is replaced on its own, so that the words between them stay
 * the same ones for everybody. Returns whether there was more than one line.
 */
export function joinLines(fragment: Y.XmlFragment): boolean {
  const lines = textOf(fragment).split('\n');
  const first = lines.findIndex((line) => line !== '');
  let at = textOf(fragment).length;
  for (const [index, line] of [...lines.entries()].slice(1).reverse()) {
    at -= line.length + 1;
    remove(fragment, at, 1);
    if (line !== '' && first < index) insert(fragment, at, { characters: ' ', look: {} });
  }
  return lines.length > 1;
}

/** `null` if the text differs anywhere else as well, or if the change would split an emoji. */
function changeWithin(before: string, after: string, replaced: Replaced): TextChange | null {
  const { at, removed } = replaced;
  const [start, end] = [before.slice(0, at), before.slice(at + removed)];
  const inserted = after.slice(at, Math.max(at, after.length - end.length));
  const isWhole = ![start, before.slice(0, at + removed), start + inserted].some((text) =>
    isHighSurrogate(text, text.length - 1),
  );
  return isWhole && start + inserted + end === after ? { at, removed, inserted } : null;
}

function equalAtStart(before: string, after: string, most: number): number {
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  return start;
}

function equalAtEnd(before: string, after: string, most: number): number {
  let end = 0;
  while (end < most && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  return end;
}

/**
 * What has changed. Among equal characters the end of the change, where the caret stands after
 * typing, decides which one is new.
 */
export function changeBetween(before: string, after: string, caret = before.length): TextChange {
  const shorter = Math.min(before.length, after.length);
  const latest = Math.min(shorter, caret - Math.max(0, after.length - before.length));
  const equalStart = equalAtStart(before, after, latest);
  const equalEnd = equalAtEnd(before, after, shorter - equalStart);
  // Halves of an emoji mean nothing on their own.
  const splits = (index: number, other: number): boolean =>
    isHighSurrogate(before, index) || isHighSurrogate(after, other);
  const start = splits(equalStart - 1, equalStart - 1) ? equalStart - 1 : equalStart;
  const isEndSplit =
    equalEnd > 0 && splits(before.length - equalEnd - 1, after.length - equalEnd - 1);
  const end = isEndSplit ? equalEnd - 1 : equalEnd;
  return {
    at: start,
    removed: before.length - start - end,
    inserted: after.slice(start, after.length - end),
  };
}

/** A place that stays beside its neighbour on one side, also if someone writes exactly there. */
export function anchorAt(
  fragment: Y.XmlFragment,
  index: number,
  side: 'left' | 'right' = 'left',
): Y.RelativePosition | null {
  const place = placeOf(fragment, index);
  if (place === null) return null;
  return Y.createRelativePositionFromTypeIndex(
    place.text ?? place.paragraph,
    place.offset,
    side === 'left' ? -1 : 0,
  );
}

/** `null` if the paragraph of the place is gone. */
export function indexOf(fragment: Y.XmlFragment, anchor: Y.RelativePosition): number | null {
  if (fragment.doc === null) return null;
  const found = Y.createAbsolutePositionFromRelativePosition(anchor, fragment.doc);
  let start = 0;
  for (const paragraph of paragraphsOf(fragment)) {
    if (found?.type === paragraph) return start;
    for (const text of textsOf(paragraph)) {
      if (found?.type === text) return start + found.index;
      start += text.length;
    }
    start += 1;
  }
  return null;
}

interface Place {
  readonly paragraph: Y.XmlElement;
  /** Missing in a paragraph nobody has written in. */
  readonly text: Y.XmlText | null;
  readonly offset: number;
}

function placeOf(fragment: Y.XmlFragment, index: number): Place | null {
  let rest = index;
  for (const paragraph of paragraphsOf(fragment)) {
    const texts = textsOf(paragraph);
    if (texts.length === 0 && rest === 0) return { paragraph, text: null, offset: 0 };
    for (const text of texts) {
      if (rest <= text.length) return { paragraph, text, offset: rest };
      rest -= text.length;
    }
    rest -= 1;
  }
  return null;
}

function insert(fragment: Y.XmlFragment, index: number, { characters, look }: Run): void {
  const place = placeOf(fragment, index);
  if (place === null) throw new Error('There is no such place in the text');
  const text = place.text ?? new Y.XmlText();
  if (place.text === null) place.paragraph.insert(0, [text]);
  // Without a look of its own the text would take over the one beside it.
  text.insert(place.offset, characters, { ...look });
}

/** A tick can outlast its list unseen, and would come back with the next one. */
function withTick(changed: ChangedLook): ChangedLook {
  const { list } = changed;
  return list === undefined || list === null ? changed : { checked: null, ...changed };
}

function setLook(fragment: Y.XmlFragment, { at, length, changed }: LookChange): void {
  let start = 0;
  for (const paragraph of paragraphsOf(fragment)) {
    // No character stands ahead of a paragraph of its own, so it keeps its list itself.
    if (at === start - 1) {
      setAttributes(paragraph, withTick(changed));
      return;
    }
    for (const text of textsOf(paragraph)) {
      const from = Math.max(at, start);
      const to = Math.min(at + length, start + text.length);
      if (from < to) text.format(from - start, to - from, { ...withTick(changed) });
      start += text.length;
    }
    start += 1;
  }
}

function setAttributes(element: unknown, changed: ChangedLook): void {
  if (!(element instanceof Y.XmlElement)) return;
  for (const [name, value] of Object.entries(changed)) {
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  }
}

/** From the end to the beginning, so that earlier places stay valid. */
function remove(fragment: Y.XmlFragment, index: number, length: number): void {
  const paragraphs = paragraphsOf(fragment);
  let end = textOf(fragment).length;
  for (const [number, paragraph] of [...paragraphs.entries()].reverse()) {
    const hasBreak = number < paragraphs.length - 1;
    // Joining adds the characters of the next paragraph, which are done already.
    const texts = textsOf(paragraph).reverse();
    if (hasBreak) end -= 1;
    if (hasBreak && index <= end && end < index + length) joinNext(fragment, number);
    for (const text of texts) {
      const start = end - text.length;
      const from = Math.max(index, start);
      const to = Math.min(index + length, end);
      if (from < to) text.delete(from - start, to - from);
      end = start;
    }
  }
}

function joinNext(fragment: Y.XmlFragment, number: number): void {
  const [paragraph, next] = paragraphsOf(fragment).slice(number, number + 2);
  if (paragraph === undefined || next === undefined) return;
  const characters = contentOf(next);
  fragment.delete(number + 1, 1);
  if (characters !== '') paragraph.insert(paragraph.length, [new Y.XmlText(characters)]);
}

function paragraphsOf(fragment: Y.XmlFragment): Y.XmlElement[] {
  return fragment.toArray().filter((node) => node instanceof Y.XmlElement);
}

function textsOf(paragraph: Y.XmlElement): Y.XmlText[] {
  return paragraph.toArray().filter((node) => node instanceof Y.XmlText);
}

function contentOf(paragraph: Y.XmlElement): string {
  return textsOf(paragraph)
    .flatMap((text) => {
      const parts: unknown = text.toDelta();
      return Array.isArray(parts) ? parts.map(charactersIn) : [];
    })
    .join('');
}

function charactersIn(part: unknown): string {
  if (typeof part !== 'object' || part === null || !('insert' in part)) return '';
  return typeof part.insert === 'string' ? part.insert : '';
}

function isHighSurrogate(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  return code >= 0xd800 && code < 0xdc00;
}
