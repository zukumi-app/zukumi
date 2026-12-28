import { beforeEach, expect, it } from 'vitest';
import * as Y from 'yjs';
import { plainContent } from './editor-schema';
import {
  anchorAt,
  changeBetween,
  indexOf,
  textOf,
  writeContent,
  type TextChange,
} from './shared-text';

function copyOf(doc: Y.Doc): Y.XmlFragment {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy.getXmlFragment('text');
}

function exchange(a: Y.XmlFragment, b: Y.XmlFragment): void {
  const [first, second] = [a.doc, b.doc];
  if (first === null || second === null) throw new Error('Both texts need a document');
  Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
  Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
}

function applyChange(fragment: Y.XmlFragment, { at, removed, inserted }: TextChange): void {
  const before = textOf(fragment);
  const after = before.slice(0, at) + inserted + before.slice(at + removed);
  writeContent(fragment, plainContent(after), at + inserted.length);
}

let mira: Y.XmlFragment;
let aylin: Y.XmlFragment;

beforeEach(() => {
  const doc = new Y.Doc();
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText('one two')]);
  doc.getXmlFragment('text').insert(0, [paragraph]);
  mira = copyOf(doc);
  aylin = copyOf(doc);
});

it.each([
  [
    'a letter among equal ones',
    { before: 'aa', after: 'aaa', caret: 2 },
    { at: 1, removed: 0, inserted: 'a' },
  ],
  [
    'a letter at the end',
    { before: 'ab', after: 'abc', caret: 3 },
    { at: 2, removed: 0, inserted: 'c' },
  ],
  [
    'a deleted letter',
    { before: 'abc', after: 'ac', caret: 1 },
    { at: 1, removed: 1, inserted: '' },
  ],
  [
    'a replaced word',
    { before: 'one two', after: 'one six', caret: 7 },
    { at: 4, removed: 3, inserted: 'six' },
  ],
  [
    'an emoji with the same first half',
    { before: '😀', after: '😁', caret: 2 },
    { at: 0, removed: 2, inserted: '😁' },
  ],
  ['nothing', { before: 'abc', after: 'abc', caret: 3 }, { at: 3, removed: 0, inserted: '' }],
])('with %s should find exactly that', (_case, { before, after, caret }, change) => {
  expect(changeBetween(before, after, caret)).toEqual(change);
});

it('OBJ-01 AK4: with a line split where someone else is writing should keep every character once', () => {
  applyChange(mira, { at: 3, removed: 1, inserted: '\n' });
  applyChange(aylin, { at: 5, removed: 0, inserted: 'XYZ' });

  exchange(mira, aylin);

  expect(textOf(mira)).toBe('one\ntXYZwo');
  expect(textOf(aylin)).toBe(textOf(mira));
});

it('OBJ-01 AK4: with two people splitting the same line should not double the rest', () => {
  applyChange(mira, { at: 2, removed: 0, inserted: '\n' });
  applyChange(aylin, { at: 5, removed: 0, inserted: '\n' });

  exchange(mira, aylin);

  expect(textOf(mira)).toBe('on\ne t\nwo');
});

it('OBJ-01 AK4: with lines joined while someone else writes in the second should keep the writing', () => {
  applyChange(mira, { at: 3, removed: 1, inserted: '\n' });
  exchange(mira, aylin);
  applyChange(mira, { at: 3, removed: 1, inserted: '' });
  applyChange(aylin, { at: 7, removed: 0, inserted: '!' });

  exchange(mira, aylin);

  expect(textOf(mira)).toBe('onetwo!');
});

it('OBJ-01 AK4: with someone writing exactly at the caret should leave the caret ahead of it', () => {
  const caret = anchorAt(mira, 3);
  applyChange(aylin, { at: 3, removed: 0, inserted: ' and' });

  exchange(mira, aylin);

  expect(caret === null ? null : indexOf(mira, caret)).toBe(3);
});

it('with an older text in paragraphs should write, split and join across them', () => {
  const second = new Y.XmlElement('paragraph');
  second.insert(0, [new Y.XmlText('three')]);
  mira.insert(1, [second]);
  expect(textOf(mira)).toBe('one two\nthree');

  applyChange(mira, { at: 8, removed: 0, inserted: 'and ' });
  applyChange(mira, { at: 6, removed: 3, inserted: '-' });

  expect(textOf(mira)).toBe('one tw-nd three');
});

it('OBJ-01 AK4: with an older text split by two people at once should keep every character once', () => {
  const second = new Y.XmlElement('paragraph');
  second.insert(0, [new Y.XmlText('three')]);
  mira.insert(1, [second]);
  exchange(mira, aylin);
  applyChange(mira, { at: 3, removed: 0, inserted: '\n' });
  applyChange(aylin, { at: 5, removed: 0, inserted: '\n' });
  applyChange(aylin, { at: 11, removed: 0, inserted: '\n' });

  exchange(mira, aylin);

  expect(textOf(mira)).toBe('one\n t\nwo\nth\nree');
  expect(textOf(aylin)).toBe(textOf(mira));
});
