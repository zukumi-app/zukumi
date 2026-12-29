/// <reference lib="esnext.typedarrays" />
import * as Y from 'yjs';
import type { Base64, Id } from '../base.ts';
import {
  emptyTextField,
  type Paragraph,
  type RichText,
  type TextField,
  type TextNode,
} from '../rich-text.ts';
import { isSameValue } from '../values.ts';
import {
  attributesOfMarks,
  attributesOfParagraph,
  elementAttributesSchema,
  marksOf,
  paragraphAttrsOf,
  runsSchema,
  type ParagraphLook,
  type TextAttributes,
} from './format.ts';

export const fragmentName = 'text';
export const paragraphName = 'paragraph';

/** Update without any change. */
const nothing = Uint8Array.of(0, 0);

/** Document of a field with everything received so far and a new random Yjs client id. */
export function openTextDoc(field: TextField): Y.Doc {
  const doc = new Y.Doc();
  openInto(doc, field);
  return doc;
}

export function openInto(doc: Y.Doc, field: TextField): void {
  for (const update of [field.state, ...(field.tail ?? [])]) {
    applyTextUpdate(doc, Uint8Array.fromBase64(update));
  }
}

/**
 * Applies an update without the tidying Yjs does on its own after formatted text of others. It would
 * be a change nobody has made, and prepared updates could make it take seconds.
 */
export function applyTextUpdate(doc: Y.Doc, update: Uint8Array, origin?: unknown): void {
  doc.transact((transaction) => {
    Y.applyUpdate(doc, update);
    // Yjs only tidies up after changes from elsewhere.
    transaction.local = true;
    // Then it also keeps the places it remembers in a text, although they have moved.
    for (const text of textsIn(doc)) text._searchMarker = [];
  }, origin);
}

function textsIn(doc: Y.Doc): Y.XmlText[] {
  return textFragment(doc)
    .toArray()
    .filter(isParagraph)
    .flatMap((paragraph) => paragraph.toArray().filter((node) => node instanceof Y.XmlText));
}

/** The part of the document that holds the paragraphs. An editor binds to it. */
export function textFragment(doc: Y.Doc): Y.XmlFragment {
  return doc.getXmlFragment(fragmentName);
}

/**
 * What the text is written in. It stays the same while people write, and changes as soon as somebody
 * replaces the text as a whole.
 */
export function basisOf(doc: Y.Doc): string {
  return textFragment(doc)
    .toArray()
    .map(({ _item: item }) =>
      item === null ? '' : `${String(item.id.client)}:${String(item.id.clock)}`,
    )
    .join(' ');
}

/** Throws on nodes, marks and attributes the format does not know. */
export function readRichText(doc: Y.Doc): RichText {
  const paragraphs = textFragment(doc).toArray().flatMap(readParagraphs);
  return { type: 'doc', content: paragraphs.length > 0 ? paragraphs : [{ type: 'paragraph' }] };
}

interface OpenParagraph extends ParagraphLook {
  readonly nodes: TextNode[];
}

/**
 * Line breaks are characters, so that nobody takes away what others write beside one. Deleting one
 * adds the paragraph it has begun to the one before.
 */
function readParagraphs(node: unknown): Paragraph[] {
  if (!isParagraph(node)) throw new Error('Unknown node in a text field');
  const runs = node.toArray().flatMap(readRuns);
  const first = elementAttributesSchema.parse(node.getAttributes());
  const paragraphs: OpenParagraph[] = [{ ...paragraphAttrsOf(first), nodes: [] }];
  for (const { insert, attributes = {} } of runs) {
    const marks = marksOf(attributes);
    for (const [index, text] of insert.split('\n').entries()) {
      if (index > 0) paragraphs.push({ ...paragraphAttrsOf(attributes), nodes: [] });
      if (text !== '') addText(paragraphs.at(-1)?.nodes ?? [], text, marks);
    }
  }
  return paragraphs.map(({ nodes, ...paragraph }) => ({
    type: 'paragraph',
    ...paragraph,
    ...(nodes.length > 0 && { content: nodes }),
  }));
}

/** Neighbours that look the same are one, however they came about. */
function addText(nodes: TextNode[], text: string, marks: TextNode['marks'] & object): void {
  const last = nodes.at(-1);
  if (last !== undefined && isSameValue(last.marks ?? [], marks)) last.text += text;
  else nodes.push({ type: 'text', text, ...(marks.length > 0 && { marks }) });
}

export function readRuns(node: unknown): { insert: string; attributes?: TextAttributes }[] {
  if (!(node instanceof Y.XmlText)) throw new Error('Unknown node in a paragraph');
  return runsSchema.parse(node.toDelta());
}

export function isParagraph(node: unknown): node is Y.XmlElement {
  return node instanceof Y.XmlElement && node.nodeName === paragraphName;
}

/** Update that replaces the whole text of the field. */
export function textUpdateFrom(content: RichText, field: TextField): Base64 {
  const doc = openTextDoc(field);
  const fragment = textFragment(doc);
  return recorded(doc, () => {
    doc.transact(() => {
      fragment.delete(0, fragment.length);
      fragment.insert(0, [newParagraph(content)]);
    });
  });
}

/** A text of its own with the given content. */
export function newTextField(generation: Id, content: RichText): TextField {
  const empty = emptyTextField(generation);
  if (isSameValue(content, empty.content)) return empty;
  return compactText({ ...empty, tail: [textUpdateFrom(content, empty)] });
}

/** Everything a change adds to the document, as one update. */
export function recorded(doc: Y.Doc, change: () => void): Base64 {
  const updates: Uint8Array[] = [];
  doc.on('update', (update: Uint8Array) => {
    updates.push(update);
  });
  change();
  return (updates.length === 0 ? nothing : Y.mergeUpdates(updates)).toBase64();
}

function newParagraph(content: RichText): Y.XmlElement {
  const element = new Y.XmlElement(paragraphName);
  setAttributes(element, attributesOfParagraph(content.content[0] ?? {}));
  const runs = runsOf(content);
  if (runs.length === 0) return element;
  const text = new Y.XmlText();
  // In one walk, because Yjs would begin anew for every single run. Every run ends its own look, so that
  // later changes beside it cannot give a paragraph the list of another one.
  text.applyDelta(runs);
  element.insert(0, [text]);
  return element;
}

export interface TextRun {
  insert: string;
  attributes: TextAttributes;
}

/** Characters with their look, line breaks included. */
export function runsOf({ content }: RichText): TextRun[] {
  const all = content.flatMap(({ content: nodes = [], ...paragraph }, index) => [
    ...(index === 0 ? [] : [{ insert: '\n', attributes: attributesOfParagraph(paragraph) }]),
    ...nodes.map(({ text, marks }) => ({ insert: text, attributes: attributesOfMarks(marks) })),
  ]);
  const runs: typeof all = [];
  for (const run of all) {
    const last = runs.at(-1);
    if (last !== undefined && isSameValue(last.attributes, run.attributes))
      last.insert += run.insert;
    else runs.push({ ...run });
  }
  return runs;
}

/** The types of Yjs only expect strings, unless the element says otherwise, but it stores these. */
type ParagraphElement = Y.XmlElement<Record<string, string | number | boolean>>;

export function setAttributes(element: ParagraphElement, attributes: TextAttributes): void {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

/** Update that ticks an item of a check list or takes the tick away. */
export function checkedUpdate(field: TextField, paragraph: number, checked: boolean): Base64 {
  const doc = openTextDoc(field);
  const beginning = beginningOf(textFragment(doc), paragraph);
  if (beginning === null) throw new RangeError('The text has no such paragraph');
  return recorded(doc, () => {
    if (beginning instanceof Y.XmlElement) {
      if (checked) setAttributes(beginning, { checked });
      else beginning.removeAttribute('checked');
    } else {
      beginning.text.format(beginning.index, 1, { checked: checked ? true : null });
    }
  });
}

interface LineBreak {
  readonly text: Y.XmlText;
  readonly index: number;
}

/** The line break that begins a paragraph, or the element if it is the first one there. */
function beginningOf(fragment: Y.XmlFragment, paragraph: number): Y.XmlElement | LineBreak | null {
  let rest = paragraph;
  for (const element of fragment.toArray().filter(isParagraph)) {
    if (rest === 0) return element;
    for (const lineBreak of lineBreaksIn(element)) {
      rest -= 1;
      if (rest === 0) return lineBreak;
    }
    rest -= 1;
  }
  return null;
}

/** One after the other, so that nothing behind the wanted one is read. */
function* lineBreaksIn(element: Y.XmlElement): Generator<LineBreak, void> {
  for (const text of element.toArray().filter((node) => node instanceof Y.XmlText)) {
    const characters = readRuns(text)
      .map(({ insert }) => insert)
      .join('');
    let index = characters.indexOf('\n');
    while (index !== -1) {
      yield { text, index };
      index = characters.indexOf('\n', index + 1);
    }
  }
}

/** Folds the received updates into the state, so that deleted characters leave the field. */
export function compactText(field: TextField): TextField {
  if (field.tail === undefined) return field;
  return withState(field, openTextDoc(field));
}

/** The field as the document has it now, without deleted characters. */
export function withState({ generation }: TextField, doc: Y.Doc): TextField {
  return {
    generation,
    content: readRichText(doc),
    state: Y.encodeStateAsUpdate(doc).toBase64(),
  };
}
