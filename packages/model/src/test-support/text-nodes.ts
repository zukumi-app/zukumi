import * as Y from 'yjs';

export function firstParagraph(fragment: Y.XmlFragment): Y.XmlElement {
  const element = fragment.get(0);
  if (!(element instanceof Y.XmlElement)) throw new Error('The text has no paragraph');
  return element;
}

export function firstText(fragment: Y.XmlFragment): Y.XmlText {
  const text = firstParagraph(fragment).get(0);
  if (!(text instanceof Y.XmlText)) throw new Error('The paragraph has no characters');
  return text;
}
