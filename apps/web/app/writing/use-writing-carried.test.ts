import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject, withTexts } from '../board/test-support';
import type { CarriedField } from '../first-sentence/carried';
import { openOnBoard, type SettledNote } from '../first-sentence/open-on-board';
import {
  adopt,
  begin,
  closed,
  endWriting,
  engine,
  focused,
  hello,
  invited,
  mayEdit,
  now,
  objects,
  prepare,
  prepareWriting,
  pressEarly,
  session,
  startOptions,
  typed,
  writeBegun,
  writing,
} from './test-support/writing-page';

vi.mock(import('./text-field'), () => ({ openTextField: vi.fn() }));

vi.mock(import('./start-field'), () => ({
  openStartField: (options) => {
    startOptions.push(options);
    return {
      hasFocus: true,
      soFar: typed.value ?? hello,
      focus: focused,
      rest: vi.fn<() => void>(),
      take: () => typed.value,
      close: closed,
    };
  },
  listenForObject: () => ({ close: () => now.pressed }),
}));

vi.mock(import('./writing-desk'), { spy: true });

const close = vi.fn<() => void>();
let settled: SettledNote | null = null;

/** Somebody comes from the overview and has written there. */
function carry(value: string): CarriedField {
  const element: HTMLTextAreaElement = Object.assign(document.createElement('textarea'), { value });
  const field: CarriedField = {
    element,
    isComposing: false,
    isFor: () => true,
    openOn: (context, invitation) => {
      settled = openOnBoard(field, null, context, invitation);
    },
    layOver: vi.fn<() => void>(),
    close,
  };
  now.carried = field;
  return field;
}

beforeEach(() => {
  prepareWriting();
  settled = null;
  objects.clear();
  session.isUntouched = true;
  typed.value = hello;
});

afterEach(endWriting);

it('BRD-03 AK1, Q-08: with a text from the overview should go on in the same field', async () => {
  const field = carry('Hello');

  await prepare();

  expect(startOptions).toHaveLength(1);
  expect(startOptions[0]?.carried).toBe(field);
  expect(adopt).toHaveBeenCalledExactlyOnceWith(hello);
  expect(begin.mock.lastCall?.[0].object.id).toBe(settled?.id);
});

it('Q-08: with a text from the overview should keep it for a reload at once', async () => {
  carry('Hello');

  await prepare();

  expect(writeBegun.mock.calls[0]?.[0]).toMatchObject([{ object: settled?.id, text: 'Hello' }]);
});

it('BRD-03 AK2: with a text from the overview should not invite to an empty board', async () => {
  carry('Hello');

  await prepare();

  expect(invited).not.toHaveBeenCalled();
});

it('Q-08: with something else in use meanwhile should bring all of the text to the board', async () => {
  pressEarly(' there');
  carry('Hello');
  vi.stubGlobal('document', {
    ...{ activeElement: { closest: () => null }, body: {}, querySelector: () => null },
  });

  await prepare();

  expect(startOptions).toHaveLength(0);
  expect(writeBegun.mock.calls[0]?.[0]).toMatchObject([{ text: 'Hello there' }]);
  expect(close).toHaveBeenCalledOnce();
});

it('BRD-02: with the board closed should still tell the text of the note, which names the board', async () => {
  carry('Hello');
  await prepare();
  const id = settled?.id ?? '';
  objects.set(id, withTexts(boardObject('note', {}, { id }), { text: 'Hello' }));

  writing.close();

  expect(settled?.text()).toBe('Hello');
});

it('with a board nobody may change should not lay a note on it', async () => {
  mayEdit.value = false;
  carry('Hello');

  await prepare();

  expect(settled).toBeNull();
  expect(engine.setDraft).not.toHaveBeenCalled();
});
