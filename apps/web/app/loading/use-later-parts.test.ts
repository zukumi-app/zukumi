import { runIn } from '~/board/test-support';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRenderer, effectScope, h, type Component, type EffectScope } from 'vue';
import { notices } from '../notice/notices';
import { useLaterParts } from './use-later-parts';
import { loaderOf } from './async-loader';

vi.mock(import('./WaitingField.vue'), async () => {
  const { defineComponent } = await import('vue');
  return { default: defineComponent({ props: { keepsText: Boolean }, setup: () => () => null }) };
});

const need = vi.fn<(areas: readonly string[], language: string) => Promise<void>>();
let scope: EffectScope;
let parts: ReturnType<typeof useLaterParts>;

beforeEach(() => {
  vi.useFakeTimers();
  need.mockResolvedValue();
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useNuxtApp', () => ({
    $areas: { need },
    $i18n: { locale: { value: 'de' } },
  }));
  vi.stubGlobal('useRouter', () => ({
    currentRoute: { value: { meta: { laterAreas: ['comments'] } } },
  }));
  scope = effectScope();
  parts = runIn(scope, useLaterParts);
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const panel: Component = { name: 'Panel' };
const file = { default: panel, [Symbol.toStringTag]: 'Module' };
/** What the framework gets when the part appears on the page. */
const shown = (part: Component): Promise<Component> => loaderOf(part)();

it('Q-08: with a part shown should load it together with the later texts of the page', async () => {
  const part = parts.part(() => Promise.resolve(file));

  expect(await shown(part)).toBe(panel);
  expect(need).toHaveBeenCalledExactlyOnceWith(['comments'], 'de');
});

it('Q-08: with time to spare should load all parts but the rare ones', async () => {
  const load = (): Promise<{ default: Component }> => Promise.resolve(file);
  const [usual, rare] = [vi.fn(load), vi.fn(load)];
  parts.part(usual);
  parts.rarePart(rare);

  parts.loadAhead();
  await vi.runAllTimersAsync();

  expect(usual).toHaveBeenCalledTimes(1);
  expect(rare).not.toHaveBeenCalled();
});

it('Q-08: with the first picture there should load at once what people need first, together', () => {
  const load = (): Promise<{ default: Component }> =>
    new Promise(() => {
      // It stays under way.
    });
  const [bar, menu, dialog] = [vi.fn(load), vi.fn(load), vi.fn(load)];
  parts.soonPart(bar);
  parts.soonPart(menu);
  parts.part(dialog);

  parts.loadSoon();

  expect(bar).toHaveBeenCalledTimes(1);
  expect(menu).toHaveBeenCalledTimes(1);
  expect(need).toHaveBeenCalledExactlyOnceWith(['comments'], 'de');
  expect(dialog).not.toHaveBeenCalled();
});

it('ZFL-15: with a part impossible to load should say so and show it after trying again', async () => {
  const load = vi
    .fn<() => Promise<{ default: Component }>>()
    .mockRejectedValueOnce(new Error('No connection'))
    .mockResolvedValue(file);
  const loaded = shown(parts.part(load));
  await vi.advanceTimersByTimeAsync(0);
  const notice = notices.value.at(-1);

  notice?.action?.run();

  expect(notice).toMatchObject({ text: 'common.missing', stays: true });
  expect(await loaded).toBe(panel);
});

/** An element of a page that only exists here, with its listeners. */
interface FakeNode {
  readonly name: string;
  readonly props: Record<string, () => void>;
  children: FakeNode[];
}
const isListener = (value: unknown): value is () => void => typeof value === 'function';
const node = (name: string): FakeNode => ({ name, props: {}, children: [] });
const { render } = createRenderer<FakeNode, FakeNode>({
  createElement: node,
  createText: node,
  createComment: () => node('comment'),
  setText: () => undefined,
  setElementText: () => undefined,
  parentNode: () => page,
  nextSibling: () => null,
  patchProp: (element, name, _before, value) => {
    const listeners = [value].flat().filter(isListener);
    element.props[name] = () => {
      for (const listener of listeners) listener();
    };
  },
  insert: (child, parent) => {
    parent.children.push(child);
  },
  remove: (child) => {
    page.children = page.children.filter((other) => other !== child);
  },
});
let page: FakeNode;

/** The part has loaded while somebody did that to the button in its place. */
async function loadedDuring(use: 'onFocus' | 'onPointerdown') {
  const clicked = vi.fn();
  const { promise: isLoaded, resolve: load } = Promise.withResolvers<{ default: Component }>();
  vi.stubGlobal('document', new EventTarget());
  page = node('page');
  const menu = parts.part(
    () => isLoaded,
    () => h('early', { onClick: clicked }),
  );
  render(h(menu), page);
  const early = page.children.find(({ name }) => name === 'early');
  early?.props[use]?.();
  load({ ...file, default: () => h('menu') });
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(0);
  const names = (): string[] => page.children.map(({ name }) => name);
  return { clicked, early, names };
}

it.each(['onPointerdown', 'onFocus'] as const)(
  'WRK-01: with a part loaded between %s and the click should leave the button until then',
  async (use) => {
    const { clicked, early, names } = await loadedDuring(use);
    expect(names()).toContain('early');

    early?.props['onClick']?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(clicked).toHaveBeenCalledOnce();
    expect(names()).not.toContain('early');
    expect(names()).toContain('menu');
  },
);

it('WRK-01: with the pointer released elsewhere should show the part without a click', async () => {
  const { clicked, names } = await loadedDuring('onPointerdown');

  document.dispatchEvent(new Event('pointerup'));
  await vi.advanceTimersByTimeAsync(300);

  expect(clicked).not.toHaveBeenCalled();
  expect(names()).toContain('menu');
});

it('WRK-01: with the focus moved on should show the part', async () => {
  const { early, names } = await loadedDuring('onFocus');

  early?.props['onBlur']?.();
  await vi.advanceTimersByTimeAsync(0);

  expect(names()).toContain('menu');
});

it('Q-08: with a part that holds others should show them in the same moment', async () => {
  page = node('page');
  const choice = parts.part(() => Promise.resolve({ ...file, default: () => h('choice') }));
  const bar = parts.partWith(
    () => Promise.resolve({ ...file, default: () => [h('bar'), h(choice)] }),
    () => [choice],
  );
  const names = (): string[] => page.children.map(({ name }) => name);

  render(h(bar), page);
  // Step by step, because a moment later everything would be there anyway.
  for (let steps = 0; steps < 100 && !names().includes('bar'); steps += 1) await Promise.resolve();

  expect(names()).toContain('bar');
  expect(names()).toContain('choice');
});
