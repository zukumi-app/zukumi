import * as Y from 'yjs';

/** Types into a paragraph the way the editor binding does it. */
export function insertText(
  fragment: Y.XmlFragment,
  text: string,
  { paragraph = 0, offset = 0 } = {},
): void {
  const element = paragraphAt(fragment, paragraph);
  const first = element.get(0);
  if (first instanceof Y.XmlText) first.insert(Math.min(offset, first.length), text);
  else element.insert(0, [new Y.XmlText(text)]);
}

export function eraseText(
  fragment: Y.XmlFragment,
  { paragraph = 0, offset = 0, length = 1 } = {},
): string {
  const text = paragraphAt(fragment, paragraph).get(0);
  if (!(text instanceof Y.XmlText)) return '';
  const start = Math.min(offset, text.length);
  const erased = String(text).slice(start, start + length);
  text.delete(start, erased.length);
  return erased;
}

export function addParagraph(fragment: Y.XmlFragment, index = fragment.length): void {
  fragment.insert(Math.min(index, fragment.length), [new Y.XmlElement('paragraph')]);
}

export function removeParagraph(fragment: Y.XmlFragment, index = 0): void {
  fragment.delete(index % fragment.length, 1);
}

function paragraphAt(fragment: Y.XmlFragment, index: number): Y.XmlElement {
  if (fragment.length === 0) addParagraph(fragment);
  const element = fragment.get(index % fragment.length);
  if (!(element instanceof Y.XmlElement)) throw new Error('The text has an unknown node');
  return element;
}
