import type { PersonRef } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { mountSetup } from '../board/test-support';
import { useSuggestions, type Suggestions } from './use-suggestions';

const persons = ['Ada', 'Grace'].map((name): PersonRef => ({
  id: crypto.randomUUID(),
  name,
  color: 'ocean',
  label: null,
}));

class FakeElement extends EventTarget {}

/** With these elements inside. */
function element(...inside: readonly HTMLElement[]): HTMLElement {
  const contains = (other: Node | null): boolean => inside.some((each) => each === other);
  return Object.assign(new HTMLElement(), { contains });
}

/** The page hears of a click once it has passed the element. */
function click(target: HTMLElement): void {
  document.dispatchEvent(Object.defineProperty(new Event('click'), 'target', { value: target }));
}

function form(people: readonly PersonRef[] = persons): {
  suggestions: Suggestions;
  field: HTMLElement;
  button: HTMLElement;
  unmount: () => void;
} {
  const [field, button] = [element(), element()];
  const choose = vi.fn<(person: PersonRef) => void>();
  const { result, unmount } = mountSetup(() =>
    useSuggestions(
      shallowRef(element(field, button)),
      () => field,
      () => people,
      choose,
    ),
  );
  return { suggestions: result, field, button, unmount };
}

beforeEach(() => {
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('shows everybody on a click into the field, with nobody active yet', () => {
  const { suggestions, field } = form();
  expect(suggestions.isShown.value).toBe(false);
  click(field);
  expect(suggestions.isShown.value).toBe(true);
  expect(suggestions.active.value).toBeUndefined();
});

it('shows nothing on a click into the field without anybody to suggest', () => {
  const { suggestions, field } = form([]);
  click(field);
  expect(suggestions.isShown.value).toBe(false);
});

it('stays as it is on a click elsewhere in the form', () => {
  const { suggestions, field, button } = form();
  click(button);
  expect(suggestions.isShown.value).toBe(false);
  click(field);
  click(button);
  expect(suggestions.isShown.value).toBe(true);
});

it('closes on a click beside the form', () => {
  const { suggestions, field } = form();
  click(field);
  click(element());
  expect(suggestions.isShown.value).toBe(false);
});

it('no longer listens once it is gone', () => {
  const { suggestions, field, unmount } = form();
  unmount();
  click(field);
  expect(suggestions.isShown.value).toBe(false);
});
