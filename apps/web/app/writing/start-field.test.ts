import type { WritingSession } from '@zukumi/engine';
import { limits } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import type { CarriedField } from '../first-sentence/carried';
import { layOver } from './frame-style';
import { openStartField, type StartField } from './start-field';
import { frameOf } from './test-support';

vi.mock(import('./frame-style'));

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () =>
      Object.assign(new EventTarget(), {
        ...{ style: {}, value: '', setAttribute: vi.fn<() => void>() },
        ...{ classList: { add: vi.fn<() => void>() }, remove: vi.fn<() => void>() },
      }),
  });
  return () => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.useRealTimers();
  };
});

const unused = (): void => undefined;

/** The canvas knows where the text lies as soon as the font is there. */
function canvas(isPlaced: boolean) {
  const frame = frameOf({});
  const now = { isPlaced, tell: unused };
  const writing: WritingSession = {
    frame,
    get isPlaced() {
      return now.isPlaced;
    },
    setContent: () => frame,
    onFrame: (listener) => {
      now.tell = () => {
        listener(frame);
      };
      return unused;
    },
    ...{ start: unused, end: unused },
  };
  return { now, writing };
}

/** Opens the field somebody has come with from the overview. */
function goOnIn(
  writing: WritingSession | null,
  opened: (field: StartField) => void = unused,
  composed = unused,
  full = unused,
): CarriedField {
  const element = Object.assign(document.createElement('textarea'), {
    ...{ value: 'Ladder', className: 'before' },
  });
  const carried: CarriedField = {
    ...{ element, isComposing: false, isFor: () => true, openOn: unused, close: unused },
    layOver: vi.fn<() => void>(),
  };
  const field = openStartField({
    ...{ parent: document.createElement('div'), writing, carried, label: 'Note' },
    ...{ keyOf: () => null, goesOn: () => false, left: unused, composed, full },
  });
  opened(field);
  return carried;
}

it('BRD-03 AK1: with the font still on its way should leave the first sentence where it is', () => {
  const { writing } = canvas(false);

  const carried = goOnIn(writing);

  expect(carried.element.className).toBe('before');
  expect(carried.layOver).not.toHaveBeenCalled();
  expect(layOver).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with the font there should lay the first sentence over the board, once', () => {
  const { now, writing } = canvas(false);
  const carried = goOnIn(writing);
  now.isPlaced = true;

  now.tell();
  now.tell();

  expect(carried.element.className).toContain('writing-field');
  expect(carried.layOver).toHaveBeenCalledTimes(1);
  expect(layOver).toHaveBeenCalledTimes(2);
});

it('BRD-03 AK1: with the font still on its way should keep the first sentence from the full field', async () => {
  const { now, writing } = canvas(false);
  const { promise: canBeTaken, resolve } = Promise.withResolvers<undefined>();
  const fields: StartField[] = [];
  goOnIn(
    writing,
    (field) => {
      fields.push(field);
    },
    () => {
      resolve(undefined);
    },
  );
  const before = fields[0]?.take();
  now.isPlaced = true;

  now.tell();
  await canBeTaken;

  expect(before).toBeNull();
  expect(fields[0]?.take()?.text).toBe('Ladder');
});

it('BRD-03 AK1: with a canvas that never draws should let go of the first sentence after a while', () => {
  vi.useFakeTimers();
  const composed = vi.fn<() => void>();
  const fields: StartField[] = [];
  goOnIn(
    canvas(false).writing,
    (field) => {
      fields.push(field);
    },
    composed,
  );
  fields[0]?.rest();
  const before = fields[0]?.take();

  vi.advanceTimersByTime(10_000);

  expect(before).toBeNull();
  expect(composed).toHaveBeenCalledTimes(1);
  expect(fields[0]?.take()?.text).toBe('Ladder');
});

it('BRD-03 AK1: with the field closed should not wait for the canvas any longer', () => {
  vi.useFakeTimers();
  const composed = vi.fn<() => void>();
  goOnIn(
    canvas(false).writing,
    (field) => {
      field.close();
    },
    composed,
  );

  vi.advanceTimersByTime(10_000);

  expect(composed).not.toHaveBeenCalled();
});

it.each([
  ['the font there already', () => canvas(true).writing],
  ['a text the canvas does not draw', () => null],
])('BRD-03 AK1: with %s should lay the first sentence over the board at once', (_case, on) => {
  const carried = goOnIn(on());

  expect(carried.layOver).toHaveBeenCalledTimes(1);
});

/** Pastes over the last letter of the field. Returns whether the browser may insert the text. */
function pasteOver(element: HTMLTextAreaElement, text: string): boolean {
  const end = element.value.length;
  Object.assign(element, { selectionStart: end - 1, selectionEnd: end });
  const clipboardData = { getData: () => text };
  return element.dispatchEvent(
    Object.assign(new Event('paste', { cancelable: true }), { clipboardData }),
  );
}

const room = limits.textCharactersWhileWriting - 'Ladde'.length;

it.each([
  ['as much as fits', 'a'.repeat(room)],
  ['line breaks of Windows that only count once', `${'a'.repeat(room - 1)}\r\n`],
])('with %s pasted should leave it to the browser', (_name, text) => {
  const full = vi.fn<() => void>();
  const { element } = goOnIn(canvas(true).writing, unused, unused, full);

  expect(pasteOver(element, text)).toBe(true);
  expect(full).not.toHaveBeenCalled();
});

it('with one character more pasted than fits should say so and take nothing of it', () => {
  const full = vi.fn<() => void>();
  const { element } = goOnIn(canvas(true).writing, unused, unused, full);

  expect(pasteOver(element, 'a'.repeat(room + 1))).toBe(false);
  expect(full).toHaveBeenCalledOnce();
});

it('with a paste that another page has refused already should not say so again', () => {
  const full = vi.fn<() => void>();
  const { element } = goOnIn(canvas(true).writing, unused, unused, full);
  Object.assign(element, { selectionStart: 0, selectionEnd: 0 });
  const clipboardData = { getData: () => 'a'.repeat(limits.textCharactersWhileWriting) };
  const event = Object.assign(new Event('paste', { cancelable: true }), { clipboardData });
  event.preventDefault();

  element.dispatchEvent(event);

  expect(full).not.toHaveBeenCalled();
});

it('with a paste between typed characters should hold it apart from them', () => {
  const append = vi.fn<(element: HTMLTextAreaElement) => void>();
  const field = openStartField({
    ...{ parent: Object.assign(document.createElement('div'), { append }), writing: null },
    ...{ label: 'Note', keyOf: () => null, goesOn: () => false, left: unused },
    ...{ composed: unused, full: unused },
  });
  const [later] = append.mock.calls[0] ?? [];
  const add = (text: string): void => {
    if (later === undefined) return;
    later.value += text;
    later.dispatchEvent(new Event('input'));
  };

  add('a');
  add('b');
  later?.dispatchEvent(new Event('paste'));
  add('pasted');
  add('c');

  expect(field.soFar.held).toEqual([
    { type: 'text', text: 'ab' },
    { type: 'text', text: 'pasted', isPasted: true },
    { type: 'text', text: 'c' },
  ]);
});
