import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeInputEvent } from './test-support/fake-input-event';
import { eraseIn, typeInto } from './type-into';

/** A field for plain text that keeps to the rules of a browser as far as they matter here. */
class FakeField extends EventTarget {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
  readonly maxLength: number;
  readonly readOnly = false;
  readonly disabled = false;

  constructor(value: string, caret: readonly [number, number] | null, maxLength = -1) {
    super();
    this.value = value;
    this.selectionStart = caret?.[0] ?? null;
    this.selectionEnd = caret?.[1] ?? null;
    this.maxLength = maxLength;
  }

  setRangeText(text: string, start: number, end: number): void {
    this.value = this.value.slice(0, start) + text + this.value.slice(end);
    this.selectionStart = start + text.length;
    this.selectionEnd = this.selectionStart;
  }
}

let heard: string[];

function focused(...field: ConstructorParameters<typeof FakeField>): FakeField {
  const target = new FakeField(...field);
  target.addEventListener('input', () => {
    heard.push(target.value);
  });
  vi.stubGlobal('document', { activeElement: target });
  return target;
}

beforeEach(() => {
  heard = [];
  vi.stubGlobal('InputEvent', FakeInputEvent);
  vi.stubGlobal('HTMLInputElement', FakeField);
  vi.stubGlobal('HTMLTextAreaElement', FakeField);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { name: 'the caret in the middle', field: ['ab', [1, 1]], text: 'x\ny', left: 'ax\nyb' },
  { name: 'a part marked', field: ['abcd', [1, 3]], text: 'x', left: 'axd' },
  { name: 'an unknown caret', field: ['ab', null], text: 'c', left: 'abc' },
  { name: 'little room left', field: ['ab', [2, 2], 3], text: 'cd', left: 'abc' },
] as const)(
  'BRD-03 AK1: with $name should write it there and tell the page',
  ({ field, ...typed }) => {
    const [value, caret, maxLength] = [field[0], field[1], field.length === 3 ? field[2] : -1];
    const target = focused(value, caret, maxLength);

    typeInto(document.activeElement, typed.text);

    expect(target.value).toBe(typed.left);
    expect(heard).toEqual([typed.left]);
  },
);

it.each([
  { name: 'nothing marked', value: 'abc', caret: [3, 3], left: 'ab' },
  { name: 'an emoji before the caret', value: 'a😀', caret: [3, 3], left: 'a' },
  { name: 'a part marked', value: 'abc', caret: [0, 2], left: 'c' },
] as const)('BRD-03 AK1: with $name should take back as much as the key', (field) => {
  const target = focused(field.value, field.caret);

  if (document.activeElement !== null) eraseIn(document.activeElement);

  expect(target.value).toBe(field.left);
  expect(heard).toEqual([field.left]);
});

it('BRD-03 AK1: with a field that writes by itself should leave it to the field', () => {
  const target = focused('ab', [2, 2]);
  target.addEventListener('beforeinput', (event) => {
    event.preventDefault();
  });

  typeInto(document.activeElement, 'c');

  expect(target.value).toBe('ab');
  expect(heard).toEqual([]);
});
