import * as Y from 'yjs';
import type { Base64 } from '../base.ts';
import type { RichText, TextField } from '../rich-text.ts';
import { isSameValue } from '../values.ts';
import {
  isParagraph,
  openTextDoc,
  readRichText,
  readRuns,
  recorded,
  runsOf,
  setAttributes,
  textFragment,
  textUpdateFrom,
  type TextRun,
} from './document.ts';
import {
  attributesOfMarks,
  attributesOfParagraph,
  marksOf,
  type TextAttributes,
} from './format.ts';

/** Characters within one paragraph, in UTF-16 units. */
export interface FoundRange {
  readonly paragraph: number;
  readonly start: number;
  readonly end: number;
}

/**
 * Changes only the found ranges, so that everything around them and what others type meanwhile stay.
 * What takes their place looks like the first character it replaces.
 */
export function replaceRanges(
  field: TextField,
  ranges: readonly FoundRange[],
  replacement: string,
): { update: Base64; after: RichText } {
  const doc = openTextDoc(field);
  const fragment = textFragment(doc);
  const starts = paragraphStarts(readRichText(doc));
  const places = ranges
    .map(({ paragraph, start, end }) => {
      const base = starts[paragraph];
      if (base === undefined) throw new RangeError('The text has no such paragraph');
      return { from: base + start, to: base + end };
    })
    // From the end, so that the places before stay what they are.
    .toSorted((a, b) => b.from - a.from);
  const update = recorded(doc, () => {
    doc.transact(() => {
      for (const { from, to } of places) {
        const attributes = attributesOfMarks(marksOf(attributesAt(fragment, from)));
        replacePart(fragment, { from, to }, [{ insert: replacement, attributes }]);
      }
    });
  });
  return { update, after: readRichText(doc) };
}

/**
 * Gives all characters a look and leaves them where they are, so that what others type meanwhile
 * stays. `null` takes something away.
 */
export function withLook(
  field: TextField,
  look: Readonly<Record<string, unknown>>,
): { update: Base64; after: RichText } {
  const doc = openTextDoc(field);
  const update = recorded(doc, () => {
    doc.transact(() => {
      for (const { text } of segmentsOf(textFragment(doc))) {
        let at = 0;
        // A line break carries the look of its line, never one of characters.
        for (const line of readRuns(text)
          .map(({ insert }) => insert)
          .join('')
          .split('\n')) {
          if (line !== '') text.format(at, line.length, { ...look });
          at += line.length + 1;
        }
      }
    });
  });
  return { update, after: readRichText(doc) };
}

/** Update that leads to the given content and leaves alone what is the same at both ends. */
export function contentUpdate(field: TextField, content: RichText): Base64 {
  const doc = openTextDoc(field);
  const fragment = textFragment(doc);
  const [element, ...others] = fragment.toArray().filter(isParagraph);
  // Several people have begun the text at the same moment. Afterwards it is one.
  if (element === undefined || others.length > 0) return textUpdateFrom(content, field);
  const before = readRichText(doc);
  const [present, wanted] = [unitsOf(before), unitsOf(content)];
  const { start, end } = sameEnds(present, wanted);
  return recorded(doc, () => {
    doc.transact(() => {
      changeBeginning(element, before, content);
      const part = wanted.slice(start, wanted.length - end);
      if (part.length === 0 && present.length === start + end) return;
      replacePart(fragment, { from: start, to: present.length - end }, runsFrom(part));
    });
  });
}

/** Where each paragraph starts if a line break counts as one character. */
function paragraphStarts({ content }: RichText): number[] {
  let start = 0;
  return content.map(({ content: nodes = [] }) => {
    const own = start;
    start += nodes.reduce((sum, { text }) => sum + text.length, 0) + 1;
    return own;
  });
}

/** One UTF-16 unit with its look. */
interface Unit {
  readonly character: string;
  readonly attributes: TextAttributes;
}

function unitsOf(content: RichText): Unit[] {
  return runsOf(content).flatMap(({ insert, attributes }) =>
    insert.split('').map((character) => ({ character, attributes })),
  );
}

function runsFrom(units: readonly Unit[]): TextRun[] {
  const runs: TextRun[] = [];
  for (const { character, attributes } of units) {
    const last = runs.at(-1);
    if (last?.attributes === attributes) last.insert += character;
    else runs.push({ insert: character, attributes });
  }
  return runs;
}

/** How many units are the same at the start and at the end, without counting any of them twice. */
function sameEnds(a: readonly Unit[], b: readonly Unit[]): { start: number; end: number } {
  const shorter = Math.min(a.length, b.length);
  const start = sameAtStart(a, b, shorter);
  return { start, end: sameAtEnd(a, b, shorter - start) };
}

function sameAtStart(a: readonly Unit[], b: readonly Unit[], most: number): number {
  let count = 0;
  while (count < most && isSameUnit(a[count], b[count])) count += 1;
  // Halves of an emoji mean nothing on their own.
  return /[\uD800-\uDBFF]/.test(a[count - 1]?.character ?? '') ? count - 1 : count;
}

function sameAtEnd(a: readonly Unit[], b: readonly Unit[], most: number): number {
  let count = 0;
  while (count < most && isSameUnit(a.at(-1 - count), b.at(-1 - count))) count += 1;
  const isHalved = count > 0 && /[\uDC00-\uDFFF]/.test(a.at(-count)?.character ?? '');
  return isHalved ? count - 1 : count;
}

function isSameUnit(first: Unit | undefined, second: Unit | undefined): boolean {
  return (
    first !== undefined &&
    first.character === second?.character &&
    isSameValue(first.attributes, second.attributes)
  );
}

/** The list and the direction of the first paragraph belong to the element around the text. */
function changeBeginning(element: Y.XmlElement, before: RichText, content: RichText): void {
  const [present, wanted] = [before, content].map((text) =>
    attributesOfParagraph(text.content[0] ?? {}),
  );
  if (wanted === undefined || isSameValue(present, wanted)) return;
  for (const name of Object.keys(present ?? {})) element.removeAttribute(name);
  setAttributes(element, wanted);
}

interface Segment {
  readonly text: Y.XmlText;
  readonly start: number;
}

function segmentsOf(fragment: Y.XmlFragment): Segment[] {
  const segments: Segment[] = [];
  let start = 0;
  for (const element of fragment.toArray().filter(isParagraph)) {
    for (const text of element.toArray().filter((node) => node instanceof Y.XmlText)) {
      segments.push({ text, start });
      start += text.length;
    }
    // Reads as a line break as well.
    start += 1;
  }
  return segments;
}

function attributesAt(fragment: Y.XmlFragment, place: number): TextAttributes | undefined {
  const segment = segmentsOf(fragment).find(
    ({ text, start }) => place >= start && place < start + text.length,
  );
  if (segment === undefined) throw new RangeError('The text has no such character');
  let end = segment.start;
  return readRuns(segment.text).find(({ insert }) => {
    end += insert.length;
    return place < end;
  })?.attributes;
}

/** The new characters go where the first of the old ones was. */
function replacePart(
  fragment: Y.XmlFragment,
  { from, to }: { readonly from: number; readonly to: number },
  runs: readonly TextRun[],
): void {
  const segments = segmentsOf(fragment);
  for (const { text, start } of segments) {
    const [first, behind] = [Math.max(from, start), Math.min(to, start + text.length)];
    // Yjs deletes from a remembered place without the looks ahead of it. Then it takes the end of a list
    // for needless, and the next paragraph would join the list. A delta always begins at the start.
    if (first < behind) text.applyDelta([{ retain: first - start }, { delete: behind - first }]);
  }
  const target =
    segments.find(({ text, start }) => from >= start && from <= start + text.length) ??
    emptySegment(fragment);
  let index = from - target.start;
  for (const { insert, attributes } of runs) {
    target.text.insert(index, insert, attributes);
    index += insert.length;
  }
}

function emptySegment(fragment: Y.XmlFragment): Segment {
  const text = new Y.XmlText();
  fragment.toArray().find(isParagraph)?.insert(0, [text]);
  return { text, start: 0 };
}
