import { beforeEach, expect, it, vi } from 'vitest';
import { pass } from '../connection/test-support';
import {
  session,
  hostOf,
  engine,
  desk,
  field,
  format,
  asked,
  interrupted,
  prepareDesk,
  type,
  createNote,
  open,
  savedText,
} from './test-support';

beforeEach(prepareDesk);

it('BAR-02 AK1: with the field in the list should save there while the canvas goes on drawing', async () => {
  const note = createNote();
  const host = hostOf();
  open(note, { host });

  type('Leim');
  desk.end();
  await pass();

  expect(host.openField).toHaveBeenCalledOnce();
  expect(field.isInFlow).toBe(true);
  expect(engine.beginWriting).toHaveBeenLastCalledWith(note.id, 'text', { waits: true });
  expect(savedText(note.id)).toBe('Leim');
});

it('BAR-02 AK1: with Tab in the list should leave the key to the browser', () => {
  open(createNote(), {
    host: hostOf(),
  });

  expect(field.onKey('next_right')).toBe(false);
  expect(desk.isWriting).toBe(true);
});

it('BAR-02 AK1: with Escape in the list should end writing there, not lead to the canvas', () => {
  const left = vi.fn<() => void>();
  open(createNote(), {
    host: hostOf({ left }),
  });

  field.onKey('leave');

  expect(desk.isWriting).toBe(false);
  expect(left).toHaveBeenCalledOnce();
  expect(engine.focus).not.toHaveBeenCalled();
});

it('BAR-02 AK1, OBJ-01 AK3: with the key for a link in the list should ask for it there and not in the bar', () => {
  const host = hostOf();
  open(createNote(), { host });
  field.onFormat({ ...format, look: { ...format.look, link: 'https://example.org' } });

  field.onAsk('link');

  expect(host.linkAsked).toHaveBeenCalledExactlyOnceWith('https://example.org');
  expect(asked).not.toHaveBeenCalled();
});

it('BAR-02 AK1: with Ctrl+Enter in the list should ask for another note there', () => {
  const next = vi.fn<() => void>();
  open(createNote(), {
    host: hostOf({ next }),
  });
  type('Leim');

  field.onKey('next_below');

  expect(next).toHaveBeenCalledOnce();
  expect(desk.isWriting).toBe(false);
});

it('BAR-02, ZUS-05 AK2: with somebody else deleting the note should keep the text and not count as finished', async () => {
  const note = createNote();
  const left = vi.fn<() => void>();
  open(note, { host: hostOf({ left }) });
  type('Leim');

  session.perform({ operations: [{ op: 'delete', object: note.id }] });
  desk.boardChanged(new Set([note.id]));
  await pass();

  expect(desk.isWriting).toBe(false);
  expect(session.state.keptTexts).toHaveLength(1);
  expect(interrupted).toHaveBeenCalledOnce();
  expect(left).not.toHaveBeenCalled();
});
