import { emptyTextField } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { jonas, mira, newId, openTab, pass } from '../connection/test-support';
import {
  server,
  session,
  engine,
  desk,
  field,
  surroundings,
  prepareDesk,
  type,
  erase,
  open,
  savedText,
  draftNote,
} from './test-support';

beforeEach(prepareDesk);

it('BRD-03 AK1: with a draft should put it on the board with the first character, in one step', async () => {
  const draft = draftNote();
  open(draft, { isDraft: true });
  await pass();
  expect(server.board.state.objects.size).toBe(0);

  type('H');
  await pass();

  expect(savedText(draft.id)).toBe('H');
  expect(server.board.entries).toHaveLength(1);
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
  expect(desk.isWriting).toBe(true);
});

it('OBJ-02 AK2: with a draft left empty should leave no trace', async () => {
  open(boardObject('text', {}, { id: newId() }), { isDraft: true });

  field.onKey('leave');
  await pass();

  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
  expect(server.board.entries).toHaveLength(0);
});

it('BRD-03 AK1: with the invitation left empty should let it lie on the board', () => {
  open(draftNote(), { isDraft: true, isInvitation: true });

  field.onKey('leave');

  expect(engine.setDraft).not.toHaveBeenCalledWith(null);
});

it('OBJ-02 AK2: with all characters of a free text deleted should remove it on leaving', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();

  desk.end();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(false);
});

it('OBJ-02 AK2: with text added by someone else meanwhile should keep the emptied free text', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const text = boardObject('text', {}, { id: newId() });
  const { id: object } = text;
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();
  await pass(400);
  field.isComposing = true;
  const theirs = other.session.view.get(object)?.texts['text'] ?? emptyTextField(object);
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hi' }] }],
  };
  const { generation } = theirs;
  const update = textUpdateFrom(content, theirs);
  other.session.perform({
    operations: [{ op: 'text', object, field: 'text', generation, update }],
    texts: [{ object, field: 'text', content }],
  });
  await pass();

  desk.end();
  await pass();

  expect(savedText(object)).toBe('Hi');
  expect(session.view.get(object)).toBeDefined();
  expect(other.session.view.get(object)).toBeDefined();
  expect(session.state.overruled).toEqual([]);
});

it('OBJ-02 AK2: with undo after leaving an emptied free text should bring it back', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  type('a');
  await pass();
  erase();
  desk.end();
  await pass();

  session.undo();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(true);
});

it('OBJ-02 AK1: with free text growing should save its width without a step for undo', async () => {
  const text = boardObject('text', {}, { id: newId() });
  open(text, { isDraft: true });
  surroundings.measuredWidth = 321;
  type('Hello');
  await pass();
  desk.end();
  expect(server.board.state.objects.get(text.id)?.props).toMatchObject({ width: 321 });

  session.undo();
  await pass();

  expect(server.board.state.objects.has(text.id)).toBe(false);
});

it('BRD-03 AK1: with Tab in the invitation should leave the key to the page', () => {
  open(draftNote(), { isDraft: true, isInvitation: true });

  expect(field.onKey('next_right')).toBe(false);
  expect(session.view.size).toBe(0);
});

it('with a draft should have nothing to move', () => {
  const draft = draftNote();
  open(draft, { isDraft: true });

  expect(desk.moveOn(mira.account)).toBe(false);
  expect(desk.object).toBe(draft.id);
});
