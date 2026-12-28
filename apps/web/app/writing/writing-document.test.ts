import { emptyTextField, plainText, type Base64, type TextField } from '@zukumi/model';
import { textUpdateFrom, yjsTextMerger } from '@zukumi/model/text';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { typing } from './shared-text';
import { WritingDocument } from './writing-document';

const place = { object: 'note', field: 'text' };

function fieldWith(text: string): TextField {
  const field = emptyTextField('00000000-0000-4000-8000-000000000001');
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
  };
  return merge(field, textUpdateFrom(content, field));
}

function merge(field: TextField, update: string): TextField {
  const text = yjsTextMerger.begin().open(field);
  const refusal = text.add(update);
  if (refusal !== null) throw new Error(refusal);
  const merged = text.finish();
  if (!merged.ok) throw new Error(merged.reason);
  return merged.field;
}

/** Types at the end of the first paragraph, as the editor does it. */
function type(document: WritingDocument, text: string): void {
  document.fragment.doc?.transact(() => {
    const paragraph = document.fragment.get(0);
    if (!(paragraph instanceof Y.XmlElement)) throw new Error('The text has no paragraph');
    const node = paragraph.get(0);
    if (node instanceof Y.XmlText) node.insert(node.length, text);
    else paragraph.insert(0, [new Y.XmlText(text)]);
  }, typing);
}

function firstText({ fragment }: WritingDocument): Y.XmlText {
  const paragraph = fragment.get(0);
  const text = paragraph instanceof Y.XmlElement ? paragraph.get(0) : undefined;
  if (!(text instanceof Y.XmlText)) throw new Error('Nothing is written yet');
  return text;
}

/** Whoever has put characters into the text with this update. */
function writersOf(update: Base64 | null): number[] {
  if (update === null) return [];
  const { structs } = Y.decodeUpdate(Uint8Array.fromBase64(update));
  return [...new Set(structs.map(({ id }) => id.client))];
}

const textOf = (document: WritingDocument): string => plainText(document.content);

it('with typing should hand over everything since the last time as one update', () => {
  const before = fieldWith('Lend');
  const onChange = vi.fn<() => void>();
  const document = new WritingDocument(place, before, 'phase', onChange);
  type(document, ' a');
  type(document, ' ladder');

  const update = document.takeUpdate();

  expect(plainText(merge(before, update ?? '').content)).toBe('Lend a ladder');
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(document.takeUpdate()).toBeNull();
});

it('ZUS-05 AK2: with more typed and text of others received should name the same basis', () => {
  const before = fieldWith('Lend');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  const { basis } = document.ownText;
  const other = new WritingDocument(place, before, 'other', () => undefined);
  type(other, ' a ladder');

  type(document, ' me');
  document.receive(merge(before, other.takeUpdate() ?? ''));

  expect(document.ownText).toMatchObject({ ...place, basis });
});

it('ZUS-05 AK2: with the whole text replaced should name another basis', () => {
  const before = fieldWith('Lend');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  const { basis } = document.ownText;

  document.receive(merge(before, textUpdateFrom(document.content, before)));

  expect(document.ownText.basis).not.toBe(basis);
});

it('OBJ-01 AK4: with text of someone else arriving should keep both and send nothing for it', () => {
  const before = fieldWith('Ladder');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  type(document, ' today');
  const own = document.takeUpdate() ?? '';
  const other = new WritingDocument(place, before, 'other', () => undefined);
  type(other, ' and saw');

  document.receive(merge(merge(before, own), other.takeUpdate() ?? ''));

  expect(textOf(document)).toContain('today');
  expect(textOf(document)).toContain('and saw');
  expect(document.takeUpdate()).toBeNull();
});

it('with updates behind the state should only take over the new ones', () => {
  const before = fieldWith('Ladder');
  const other = new WritingDocument(place, before, 'other', () => undefined);
  type(other, ' and saw');
  const update = other.takeUpdate() ?? '';
  const document = new WritingDocument(place, before, 'phase', () => undefined);

  document.receive({ ...before, tail: [update] });
  document.receive({ ...before, tail: [update] });

  expect(textOf(document)).toBe('Ladder and saw');
});

it('ZFL-13 AK1, AK2: with the phase taken back should remove the own text and keep that of others', () => {
  const before = fieldWith('Ladder');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  type(document, ' today');
  type(document, ' only');
  const saved = merge(before, document.takeUpdate() ?? '');
  const other = new WritingDocument(place, saved, 'other', () => undefined);
  type(other, '!');
  const current = merge(saved, other.takeUpdate() ?? '');
  document.receive(current);

  const update = document.revert('undo');

  expect(plainText(merge(current, update ?? '').content)).toBe('Ladder!');
  expect(document.revert('redo')).not.toBeNull();
  expect(textOf(document)).toBe('Ladder today only!');
});

it('OBJ-01 AK4: with a change of someone else saved ahead of an own one should take over both', () => {
  const before = fieldWith('Ladder');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  type(document, ' today');
  const own = document.takeUpdate() ?? '';
  document.receive({ ...before, tail: [own] });
  const other = new WritingDocument(place, before, 'other', () => undefined);
  type(other, ' and saw');
  const theirs = other.takeUpdate() ?? '';
  type(other, ' and nails');
  const later = other.takeUpdate() ?? '';

  document.receive({ ...before, tail: [theirs, own] });
  document.receive({ ...before, tail: [theirs, own, later] });

  expect(textOf(document)).toContain(' and saw and nails');
  expect(textOf(document)).toContain(' today');
});

it('ZFL-13 AK2: with undo while two people write should take back only the own characters', () => {
  const before = fieldWith('Ladder');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  const other = new WritingDocument(place, before, 'other', () => undefined);
  type(document, ' today');
  type(other, ' and saw');
  const own = document.takeUpdate() ?? '';
  document.receive({ ...before, tail: [other.takeUpdate() ?? '', own] });

  document.inputs.undo();

  expect(textOf(document)).toBe('Ladder and saw');
});

it('ZFL-13 AK2: with undo of the first characters should keep what others have written beside them', () => {
  const before = emptyTextField('00000000-0000-4000-8000-000000000001');
  const document = new WritingDocument(place, before, 'phase', () => undefined);
  type(document, 'one');
  const own = document.takeUpdate() ?? '';
  const other = new WritingDocument(place, { ...before, tail: [own] }, 'other', () => undefined);
  type(other, ' two');
  document.receive({ ...before, tail: [own, other.takeUpdate() ?? ''] });

  document.inputs.undo();

  expect(textOf(document)).toBe(' two');
});

it('ZFL-13 AK2: with a deletion taken back in the field and again on the board should keep the text', () => {
  const field = fieldWith('ax');
  const document = new WritingDocument(place, field, 'phase', () => undefined);
  const text = firstText(document);
  document.fragment.doc?.transact(() => {
    text.delete(1, 1);
  }, typing);
  document.inputs.undo();

  document.revert('undo');

  expect(plainText(document.content)).toBe('ax');
});

it('ZFL-13 AK2: with text taken back and repeated in the field should still take all of it back on the board', () => {
  const field = fieldWith('ax');
  const document = new WritingDocument(place, field, 'phase', () => undefined);
  const text = firstText(document);
  document.fragment.doc?.transact(() => {
    text.insert(2, 'yz');
  }, typing);
  document.inputs.undo();
  document.inputs.redo();

  document.revert('undo');
  const undone = plainText(document.content);
  document.revert('redo');

  expect(undone).toBe('ax');
  expect(plainText(document.content)).toBe('axyz');
});

it('ZFL-13 AK2: with undo and redo several times should write under another number each time', () => {
  const field = fieldWith('ax');
  const document = new WritingDocument(place, field, 'phase', () => undefined);
  const text = firstText(document);
  document.fragment.doc?.transact(() => {
    text.delete(1, 1);
    text.insert(1, 'yz');
  }, typing);
  const written = writersOf(document.takeUpdate());

  const later = (['undo', 'redo', 'undo', 'redo'] as const).map((direction) =>
    writersOf(document.revert(direction)),
  );

  const writers = [...written, ...later.flat(), document.writer];
  expect(later.map(({ length }) => length)).toEqual([1, 1, 1, 1]);
  expect(new Set(writers).size).toBe(6);
  expect(textOf(document)).toBe('ayz');
});

it('ZFL-13 AK2: with a second phase should go on in the same text under another number', () => {
  const field = fieldWith('Lend');
  const first = new WritingDocument(place, field, 'first', () => undefined);
  type(first, ' a');
  const saved = merge(field, first.takeUpdate() ?? '');
  const { writer } = first;
  const second = new WritingDocument(
    place,
    saved,
    { id: 'second', earlier: first },
    () => undefined,
  );

  type(second, ' ladder');

  expect(second.writer).not.toBe(writer);
  expect(first.takeUpdate()).toBeNull();
  expect(textOf(second)).toBe('Lend a ladder');
  expect(plainText(merge(saved, second.takeUpdate() ?? '').content)).toBe('Lend a ladder');
});

it('ZUS-05 AK2: with something the board has refused should not build on it', () => {
  const field = fieldWith('Lend');
  const first = new WritingDocument(place, field, 'first', () => undefined);
  type(first, ' refused');
  first.takeUpdate();

  const second = new WritingDocument(
    place,
    field,
    { id: 'second', earlier: first },
    () => undefined,
  );

  expect(textOf(second)).toBe('Lend');
});
