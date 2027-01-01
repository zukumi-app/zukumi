import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { waitForField } from './waiting-field';
import { FakePage } from './test-support/fake-page';
import { FakeInputEvent } from '../keyboard/test-support/fake-input-event';
import { FakeElement, focusedOn, insertText } from './test-support/fake-element';
import { FakeInput } from './test-support/fake-input';
import { FakeTextArea } from './test-support/fake-text-area';
import { FakeKey } from './test-support/fake-key';

let page: FakePage;

beforeEach(() => {
  vi.useFakeTimers();
  insertText.mockReset();
  page = new FakePage();
  focusedOn.page = page;
  vi.stubGlobal('document', page);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('HTMLTextAreaElement', FakeTextArea);
  vi.stubGlobal('InputEvent', FakeInputEvent);
  vi.stubGlobal('KeyboardEvent', FakeKey);
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

/** The canvas has the focus, and the field for the new object is still loading. */
function setUp(isMeant?: () => boolean, title = new FakeElement(true)) {
  const canvas = new FakeElement();
  canvas.focus();
  const waiting = waitForField('Loading', 'keeps', isMeant);
  const keys: string[] = [];
  title.addEventListener('keydown', (event) => {
    if (!(event instanceof FakeKey)) return;
    const { key, ctrlKey, shiftKey } = event;
    keys.push(`${ctrlKey ? 'Ctrl+' : ''}${shiftKey ? 'Shift+' : ''}${key}`);
  });
  const press = (
    key: string,
    options: { isComposing?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {},
  ): boolean =>
    page.activeElement.dispatchEvent(new FakeKey('keydown', { key, ...options, cancelable: true }));
  const open = async (beforeField = (): void => undefined): Promise<void> => {
    waiting.arrived();
    beforeField();
    title.focus();
    await Promise.resolve();
    await nextTick();
  };
  return { canvas, keys, open, press, waiting };
}

it('OBJ-10 AK1: with Escape before the title is open should close it as soon as it is there', async () => {
  const { keys, open, press } = setUp();

  press('Escape');
  await open();

  expect(keys).toEqual(['Escape']);
});

it('OBJ-10 AK1: with Escape before the title is open should give the next keys to the canvas', () => {
  const { canvas, press } = setUp();

  press('Escape');

  expect(page.activeElement).toBe(canvas);
});

it('OBJ-10 AK1: with text typed before Escape should keep it in the title', async () => {
  const { open, press } = setUp();
  page.activeElement.value = 'Sprint';

  press('Escape');
  await open();

  expect(insertText).toHaveBeenCalledExactlyOnceWith('Sprint');
});

it('OBJ-10 AK1: with another field focused before the title is there should not write into it', async () => {
  setUp();
  page.activeElement.value = 'Sprint';

  new FakeElement(true).focus();
  await Promise.resolve();

  expect(insertText).not.toHaveBeenCalled();
});

it.each(['Escape', 'another place'])(
  'ZUS-07 AK1: with the field left by %s should be closed and give back what was typed',
  async (way) => {
    const { canvas, open, press, waiting } = setUp();
    page.activeElement.value = 'Sprint';
    expect(waiting.isOpen()).toBe(true);

    if (way === 'Escape') press('Escape');
    else canvas.focus();

    expect(waiting.isOpen()).toBe(false);
    expect(waiting.takeBack()).toBe('Sprint');
    await open();
    expect(insertText).not.toHaveBeenCalled();
  },
);

it('OBJ-10 AK1: with a field open that belongs to another object should not write into it', async () => {
  const { open } = setUp(() => false);
  page.activeElement.value = 'Sprint';

  await open();

  expect(insertText).not.toHaveBeenCalled();
});

it('OBJ-10 AK1: with Escape during composition should leave the key to the input method', () => {
  const { press } = setUp();
  const waiting = page.activeElement;

  const isLeftAlone = press('Escape', { isComposing: true });

  expect(isLeftAlone).toBe(true);
  expect(page.activeElement).toBe(waiting);
});

it('PER-11 AK1: with a dialog that first focuses its close button should still hand over to its field', async () => {
  const { open } = setUp();
  page.activeElement.value = 'dupl';
  const openDialog = (): void => {
    new FakeElement(false, true).focus();
  };

  await open(openDialog);

  expect(insertText).toHaveBeenCalledExactlyOnceWith('dupl');
});

it('OBJ-10 AK1: with a space typed last should keep it', async () => {
  const { open } = setUp();
  page.activeElement.value = 'Sprint ';

  await open();

  expect(insertText).toHaveBeenCalledExactlyOnceWith('Sprint ');
});

it('ZUS-07 AK1: with Ctrl and Enter before the field is open should send what has been typed', async () => {
  const { keys, open, press } = setUp();
  page.activeElement.value = 'Who has the key?';

  press('Enter', { ctrlKey: true });
  await open();

  expect(insertText).toHaveBeenCalledExactlyOnceWith('Who has the key?');
  expect(keys).toEqual(['Ctrl+Enter']);
});

it('OBJ-11 AK1: with Tab and Enter typed for a text on the board should press them there in their order', async () => {
  const { keys, open } = setUp();
  page.activeElement.value = 'Garden\tBeds\nPaths';
  insertText.mockImplementation((text: string) => keys.push(text));

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(keys).toEqual(['Garden', 'Tab', 'Beds', 'Enter', 'Paths']);
});

it('OBJ-11 AK1: with the caret moved while typing should repeat the keys in their order', async () => {
  const { keys, open, press } = setUp();
  const waiting = page.activeElement;
  insertText.mockImplementation((text: string) => keys.push(text));
  waiting.value = 'ab';
  press('ArrowLeft', { shiftKey: true });
  waiting.moveCaret(1, 2);
  press('Home');
  waiting.moveCaret(0);
  press('X');
  waiting.value = 'Xab';
  waiting.moveCaret(1);

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(keys).toEqual(['ab', 'Shift+ArrowLeft', 'Home', 'X']);
});

it('OBJ-11 AK1: with a character taken back before the caret moves should only repeat what is left', async () => {
  const { keys, open, press } = setUp();
  const waiting = page.activeElement;
  insertText.mockImplementation((text: string) => keys.push(text));
  waiting.value = 'ab';
  press('Backspace');
  waiting.value = 'a';
  press('ArrowLeft');
  waiting.moveCaret(0);
  press('Delete');
  waiting.value = '';

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(keys).toEqual(['a', 'ArrowLeft', 'Delete']);
});

it('PER-11 AK1: with the caret moved before a search is open should put it there and pass on the way down', async () => {
  const search = new FakeInput();
  const { keys, open, press } = setUp(undefined, search);
  page.activeElement.value = 'note';
  press('ArrowDown');
  press('ArrowLeft');
  page.activeElement.moveCaret(3);
  search.moveCaret(4);

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(search.setSelectionRange).toHaveBeenCalledExactlyOnceWith(3, 3, 'none');
  expect(keys).toEqual(['ArrowDown']);
});

it('PER-11 AK1: with Enter before the field of a form is open should send the form with what was typed', async () => {
  const address = new FakeInput();
  const { open } = setUp(undefined, address);
  page.activeElement.value = 'https://example.org\n';

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(insertText).toHaveBeenCalledExactlyOnceWith('https://example.org');
  expect(address.send).toHaveBeenCalledOnce();
});

it('PER-11 AK1: with Enter used by the field itself should not send its form as well', async () => {
  const address = new FakeInput();
  address.addEventListener('keydown', (event) => {
    event.preventDefault();
  });
  const { open } = setUp(undefined, address);
  page.activeElement.value = 'note\n';

  await open();
  await vi.advanceTimersByTimeAsync(0);

  expect(address.send).not.toHaveBeenCalled();
});
