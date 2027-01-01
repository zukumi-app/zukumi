import { limits, plainText } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { jonas, newId, openTab, pass } from '../connection/test-support';
import { lockedByRound } from '../rounds/test-support';
import {
  noText,
  server,
  session,
  field,
  interrupted,
  prepareDesk,
  type,
  removeLast,
  createNote,
  open,
  savedText,
  richText,
  endsOfKept,
  replaceText,
} from './test-support';

beforeEach(prepareDesk);

it('ZUS-05 AK2: with a text refused should show what is saved, keep the own one and save what comes next', async () => {
  const note = createNote();
  open(note);
  type('One');
  await pass(400);
  type('x'.repeat(limits.textCharacters));
  await pass(400);

  expect(plainText(field.document.content)).toBe('One');
  expect(field.isOpen).toBe(true);
  expect(session.state.keptTexts).toMatchObject([
    { object: note.id, field: 'text', cause: 'limit_reached' },
  ]);
  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toHaveLength(
    limits.textCharacters + 3,
  );
  type(' two');
  await pass(400);

  expect(savedText(note.id)).toBe('One two');
  expect(session.state.keptTexts).toHaveLength(1);
  expect(interrupted).not.toHaveBeenCalled();
});

it('ZUS-05 AK2: with more typed before the refusal arrives should keep that as well', async () => {
  const note = createNote();
  open(note);
  // Shifts the saving against the rhythm of the simulated network.
  await pass(5);
  type('x'.repeat(limits.textCharacters + 1));
  await pass(301);
  type(' and more');

  await pass(100);

  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toMatch(/x and more$/);
  expect(session.state.keptTexts).toHaveLength(1);
  expect(plainText(field.document.content)).toBe('');
});

it('OBJ-01 AK2, ZUS-05 AK2: with a refusal during a composition should wait until it has ended', async () => {
  const note = createNote();
  open(note);
  type('x'.repeat(limits.textCharacters + 1));
  field.isComposing = true;
  const composing = field;
  await pass(500);
  expect(composing.isOpen).toBe(true);

  composing.isComposing = false;
  composing.onComposed();

  expect(composing.isOpen).toBe(false);
  expect(field.isOpen).toBe(true);
  expect(plainText(field.document.content)).toBe('');
});

it('WRK-04 AK15: with a note refused that was to appear without a name should say so of what was typed last', async () => {
  server.rules = [lockedByRound];
  session.setIncognito({ unnamedBy: newId() });
  const note = createNote();
  open(note);
  type('Secret');

  await pass();

  expect(session.state.undecided).toHaveLength(1);
  expect(session.state.keptTexts).toMatchObject([
    { object: note.id, cause: 'deleted', wasUnnamed: true, content: richText('Secret') },
  ]);
});

it('with an earlier kept text of the same note should not take it for a new refusal', async () => {
  const note = createNote();
  await pass();
  session.keepText({ object: note.id, field: 'text', content: noText }, 'changed');
  open(note);
  const opened = field;
  type('One');

  await pass(400);

  expect(opened.isOpen).toBe(true);
  expect(savedText(note.id)).toBe('One');
});

it('ZUS-05 AK2: with a second thought refused as well should keep both', async () => {
  const note = createNote();
  open(note);
  type('x'.repeat(limits.textCharacters - 5));
  await pass(1_000);

  type('FIRST THOUGHT');
  await pass(1_000);
  type('SECOND THOUGHT');
  await pass(1_000);

  expect(endsOfKept()).toEqual(['FIRST THOUGHT', 'SECOND THOUGHT']);
  expect(savedText(note.id)).toHaveLength(limits.textCharacters - 5);
});

it('ZUS-05 AK2: with a text kept earlier should not lose it to a new refusal in the same note', async () => {
  const note = createNote();
  await pass();
  session.keepText({ object: note.id, field: 'text', content: richText('Yesterday') }, 'changed');
  open(note);

  type('z'.repeat(limits.textCharacters + 1));
  await pass(1_000);

  expect(session.state.keptTexts).toHaveLength(2);
  expect(plainText(session.state.keptTexts[0]?.content ?? noText)).toBe('Yesterday');
});

it('ZUS-05 AK2: with a typing mistake corrected before the refusal arrives should keep the text once', async () => {
  const note = createNote();
  open(note);
  // Shifts the saving against the rhythm of the simulated network.
  await pass(5);
  type(`${'x'.repeat(limits.textCharacters)}Helo`);
  await pass(301);
  removeLast(1);
  type('lo');

  await pass(1_000);

  expect(endsOfKept()).toEqual(['Hello']);
});

it('OBJ-01 AK2, ZUS-05 AK2: with more composed after a refusal should keep all of it once', async () => {
  const note = createNote();
  open(note);
  type(`${'x'.repeat(limits.textCharacters)}One`);
  field.isComposing = true;
  const composing = field;
  await pass(500);
  removeLast(1);
  type('ce more');
  await pass(500);

  composing.isComposing = false;
  composing.onComposed();
  await pass(500);

  expect(endsOfKept()).toEqual(['Once more']);
  expect(plainText(field.document.content)).toBe('');
});

it('ZUS-05 AK2: with a text replaced in one new note should still keep a refused text of another', async () => {
  const replaced = createNote();
  open(replaced);
  type('Agenda: ');
  await pass(1_000);
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  replaceText(other.session, replaced.id, 'Taken over');
  type('bring chairs');
  await pass(3_000);
  const note = createNote();
  await pass();
  open(note);

  type(`${'x'.repeat(limits.textCharacters)}IMPORTANT`);
  await pass(1_000);

  expect(endsOfKept()).toEqual(['Agenda: bring chairs', 'IMPORTANT']);
});
