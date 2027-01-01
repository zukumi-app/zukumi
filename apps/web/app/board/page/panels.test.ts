import type { Aside, Right } from '@zukumi/model';
import type { BoardDetails, BoardVersion } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowReactive, shallowRef, watch } from 'vue';
import type { SessionState } from '~/connection/session-contract';
import { reportsMark } from '~/reports/report-link';
import { boardDetailsOf } from '~/session/test-support';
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

function openDialogs(isVisit = false) {
  const record = vi.fn<(step: Aside) => void>();
  const panel = shallowRef<Panel | null>(null);
  const isSearchOpen = shallowRef(true);
  const board = shallowRef<BoardDetails | null>(boardDetailsOf({ isVisit }));
  const session = shallowRef<Pick<SessionState, 'connection'> | null>(null);
  const isSharing = shallowRef(false);
  const right = shallowRef<Right>(isVisit ? 'edit' : 'full');
  const dialogs = within(() =>
    usePageDialogs({
      opened: { board, session, isSharing },
      access: { right: computed(() => right.value), isVisit: computed(() => isVisit) },
      panels: { panel, isSearchOpen },
      view: { boardView: { value: { record } } },
    }),
  );
  return { record, panel, isSearchOpen, board, session, isSharing, right, ...dialogs };
}

const version: BoardVersion = {
  id: 'version',
  at: '2026-12-28T10:00:00.000Z',
  kind: 'automatic',
  name: null,
  by: null,
};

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
  viewed.value = version;
  const step: Aside = { undo: vi.fn<() => void>(), redo: vi.fn<() => void>() };

  versionRestored(step);

  expect(viewed.value).toBeNull();
  expect(record).toHaveBeenCalledExactlyOnceWith(step);
  expect(reload).toHaveBeenCalledOnce();
});

it.each<[string, Right, Panel, BoardVersion | null, Panel | null]>([
  ['the versions open and only the right to view left', 'view', 'versions', null, null],
  ['the deleted objects open and only the right to comment left', 'comment', 'deleted', null, null],
  ['another panel open and only the right to view left', 'view', 'people', null, 'people'],
  ['more rights than before', 'full', 'versions', version, 'versions'],
])('ZUG-10: with %s should show the past only to whoever may see it', async (...row) => {
  const [, given, opened, expectedVersion, expectedPanel] = row;
  const { viewed, panel, right } = openDialogs();
  panel.value = opened;
  viewed.value = version;
  await nextTick();

  right.value = given;
  await nextTick();

  expect([viewed.value, panel.value]).toEqual([expectedVersion, expectedPanel]);
});

it('with nothing changed by it should leave undo alone', () => {
  const { versionRestored, record } = openDialogs();

  versionRestored(null);

  expect(record).not.toHaveBeenCalled();
});

it.each<[string, Right, 'view' | 'edit', readonly boolean[]]>([
  ['the right to edit left', 'edit', 'edit', [true, false]],
  ['the right to look left, which is enough for a file', 'view', 'view', [true, false]],
  ['too little left for a file', 'view', 'edit', [false, false]],
  ['everything as before', 'full', 'edit', [true, true]],
])(
  'with %s should leave only the dialogs open that it is enough for',
  async (_case, left, exportRight, expected) => {
    const { board, right, isFileOpen, isSharing } = openDialogs();
    [isFileOpen.value, isSharing.value] = [true, true];

    board.value = boardDetailsOf({ exportRight });
    right.value = left;
    await nextTick();

    expect([isFileOpen.value, isSharing.value]).toEqual(expected);
  },
);

it.each(['no_access', 'signed_out'] as const)(
  'with the connection ended by %s should close both, although the last right stays',
  async (reason) => {
    const { session, isFileOpen, isSharing } = openDialogs();
    [isFileOpen.value, isSharing.value] = [true, true];

    session.value = { connection: { type: 'ended', reason } };
    await nextTick();

    expect([isFileOpen.value, isSharing.value]).toEqual([false, false]);
  },
);

it('with the access gone should open neither of them any more', async () => {
  const { session, isFileOpen, isSharing } = openDialogs();
  session.value = { connection: { type: 'ended', reason: 'no_access' } };
  await nextTick();

  [isFileOpen.value, isSharing.value] = [true, true];
  await nextTick();

  expect([isFileOpen.value, isSharing.value]).toEqual([false, false]);
});

it('with the connection only interrupted should keep both open', async () => {
  const { session, isFileOpen, isSharing } = openDialogs();
  [isFileOpen.value, isSharing.value] = [true, true];

  session.value = { connection: { type: 'waiting' } };
  await nextTick();

  expect([isFileOpen.value, isSharing.value]).toEqual([true, true]);
});

it('with a visit of the administration should let it see who has access until it ends', async () => {
  const { right, session, isSharing } = openDialogs(true);
  isSharing.value = true;

  right.value = 'view';
  await nextTick();
  const during = isSharing.value;
  session.value = { connection: { type: 'ended', reason: 'no_access' } };
  await nextTick();

  expect([during, isSharing.value]).toEqual([true, false]);
});
