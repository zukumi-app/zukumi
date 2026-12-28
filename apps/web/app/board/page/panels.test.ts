import type { Aside } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowReactive, shallowRef, watch } from 'vue';
import { reportsMark } from '~/reports/report-link';
import { usePageDialogs, usePagePanels } from './panels';
import type { Panel } from './types';

const navigateTo = vi.fn<(to: object, options: object) => Promise<void>>();
let scope = effectScope();

beforeEach(() => {
  scope = effectScope();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('navigateTo', navigateTo);
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  };
});

function within<Value>(setUp: () => Value): Value {
  const opened = scope.run(setUp);
  if (opened === undefined) throw new Error('The page is gone');
  return opened;
}

interface Page {
  query?: Record<string, string>;
  hash?: string;
  mayModerate?: boolean;
  toggleSearch?: () => void;
}

function open({ query = {}, hash = '', mayModerate = false, toggleSearch }: Page = {}) {
  const route = shallowReactive({ query, hash });
  const powers = shallowRef({ mayModerate });
  const boardView = shallowRef(toggleSearch === undefined ? null : { toggleSearch });
  const panels = within(() =>
    usePagePanels({ base: { route }, workshop: { powers }, view: { boardView } }),
  );
  return { route, powers, ...panels };
}

it.each<[string, Page, Panel | null]>([
  ['the usual address', {}, null],
  ['the address of the notes', { query: { notes: '' } }, 'speaker'],
])('with %s should begin with the right panel', (_case, page, expected) => {
  expect(open(page).panel.value).toBe(expected);
});

it('with a link to the reports should open them once the person may see them', async () => {
  const { panel, powers } = open({ hash: reportsMark });
  const before = panel.value;

  powers.value = { mayModerate: true };
  await nextTick();

  expect(before).toBeNull();
  expect(panel.value).toBe('reports');
});

it('with a link to the reports should take it out of the address, so that it works again', () => {
  open({ hash: reportsMark, mayModerate: true });

  expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ hash: '' }, { replace: true });
});

it('with the same button pressed twice should open and close the panel', () => {
  const { panel, togglePanel } = open();

  togglePanel('people');
  const opened = panel.value;
  togglePanel('people');

  expect([opened, panel.value]).toEqual(['people', null]);
});

it('with the search over a panel should bring the panel back instead of closing it', () => {
  const { panel, isSearchOpen, togglePanel } = open();
  togglePanel('people');
  isSearchOpen.value = true;

  togglePanel('people');

  expect([panel.value, isSearchOpen.value]).toEqual(['people', false]);
});

it.each([
  ['isFrameListOpen', 'frames'],
  ['isOutlineOpen', 'outline'],
] as const)('with %s set should open that panel in place of the search', (name, expected) => {
  const page = open();
  page.isSearchOpen.value = true;

  page[name].value = true;

  expect([page.panel.value, page.isSearchOpen.value]).toEqual([expected, false]);
});

it('with the search over the list of frames should not count it as open', () => {
  const { isFrameListOpen, isSearchOpen, togglePanel } = open();
  togglePanel('frames');

  isSearchOpen.value = true;

  expect(isFrameListOpen.value).toBe(false);
});

it('with another panel open should not close it together with the list of frames', () => {
  const { panel, isFrameListOpen, togglePanel } = open();
  togglePanel('people');

  isFrameListOpen.value = false;

  expect(panel.value).toBe('people');
});

it('with no board yet should remember that the search is wanted', () => {
  const { isSearchOpen, toggleSearch } = open();

  toggleSearch();

  expect(isSearchOpen.value).toBe(true);
});

it('with a board should leave the search to it', () => {
  const toggleSearch = vi.fn<() => void>();
  const page = open({ toggleSearch });

  page.toggleSearch();

  expect(toggleSearch).toHaveBeenCalledOnce();
  expect(page.isSearchOpen.value).toBe(false);
});

function openDialogs() {
  const record = vi.fn<(step: Aside) => void>();
  const panel = shallowRef<Panel | null>(null);
  const isSearchOpen = shallowRef(true);
  const dialogs = within(() =>
    usePageDialogs({
      panels: { panel, isSearchOpen },
      view: { boardView: { value: { record } } },
    }),
  );
  return { record, panel, isSearchOpen, ...dialogs };
}

it('with a panel opened should close the search', async () => {
  const { panel, isSearchOpen } = openDialogs();

  panel.value = 'versions';
  await nextTick();

  expect(isSearchOpen.value).toBe(false);
});

it('with an earlier state brought back should show the present one and list the versions anew', () => {
  const { viewed, versionPanel, versionRestored, record } = openDialogs();
  const reload = vi.fn<() => Promise<void>>().mockResolvedValue();
  versionPanel.value = { reload };
  viewed.value = {
    ...{ id: 'version', at: '2026-12-28T10:00:00.000Z', kind: 'automatic', name: null, by: null },
  };
  const step: Aside = { undo: vi.fn<() => void>(), redo: vi.fn<() => void>() };

  versionRestored(step);

  expect(viewed.value).toBeNull();
  expect(record).toHaveBeenCalledExactlyOnceWith(step);
  expect(reload).toHaveBeenCalledOnce();
});

it('with nothing changed by it should leave undo alone', () => {
  const { versionRestored, record } = openDialogs();

  versionRestored(null);

  expect(record).not.toHaveBeenCalled();
});
