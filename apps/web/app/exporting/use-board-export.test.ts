import type { Drawing } from '@zukumi/engine/export';
import { cellField, columnsOf, rowsOf, tableOf, type DocumentView } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { saveFile } from '../api/save-file';
import { boardObject, mountSetup, viewOf, withTexts } from '../board/test-support';
import { dismissNotices, notices } from '../notice/notices';
import { openBoardExport, type ExportSource, type OpenedExport } from './board-export';
import type { Look } from './choices';
import { useBoardExport, type ExportedBoard } from './use-board-export';
import { boardDetailsOf, signedIn, somebody } from '../session/test-support';

vi.mock('../api/save-file');
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});
vi.mock('./board-export');
const openExport = vi.mocked(openBoardExport, { partial: true });

const look: Look = { scale: 1, scheme: 'light', background: true, notePaper: 'flat' };
const card = { ...boardObject('card', { assignee: 'mira' }), id: 'card' };
const note = { ...boardObject('note'), id: 'note' };
const whole = viewOf(card, note);
const view = shallowRef<DocumentView>(whole);
const mayName = shallowRef(true);
const mira: PersonRef = { id: 'mira', name: 'Mira Sandhoff', color: 'ocean', label: null };
const drawings = (...titles: (string | null)[]) =>
  titles.map((title): Drawing => ({
    ...{ title, view: { x: 0, y: 0, width: 1, height: 1 } },
    ...{ groups: [], reading: [], order: [] },
  }));

const create = vi.fn<OpenedExport['create']>();
const close = vi.fn<() => void>();
const reported = vi.fn();
const loadPeople = vi.fn<ExportedBoard['loadPeople']>();
let locale: string;
let mounted: ReturnType<typeof mountSetup<ReturnType<typeof useBoardExport>>> | undefined;

function mount() {
  mounted = mountSetup(() =>
    useBoardExport({
      board: boardDetailsOf({ name: 'Tool wall', language: 'de' }),
      ...{ view: () => view.value, votes: new Map([['note', 1200]]), loadPeople },
      mayName: () => mayName.value,
      ...{ nameOf: () => null, loadPicture: vi.fn() },
    }),
  );
  return mounted;
}

async function ready() {
  const { result } = mount();
  await vi.waitUntil(() => result.source.value !== null);
  return result;
}

const sourceGiven = (): ExportSource => {
  const [source] = openExport.mock.lastCall ?? [];
  if (source === undefined) throw new Error('Nothing was opened');
  return source;
};
function signIn(id: string): void {
  signedIn.value = somebody(id);
}
const savedNames = () => vi.mocked(saveFile).mock.calls.map(([, name]) => name);

beforeEach(() => {
  vi.clearAllMocks();
  locale = 'en';
  signIn('mira');
  view.value = whole;
  mayName.value = true;
  create.mockReset().mockImplementation((format) => Promise.resolve(new Blob([format])));
  openExport.mockReset().mockResolvedValue({ create, close });
  loadPeople.mockReset().mockResolvedValue({ people: [mira], assignable: [] });
  for (const [name, value] of Object.entries({
    ...{ computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch, reportError: reported },
    useText:
      () =>
      (key: string, values: Record<string, unknown> = {}) =>
        [key, ...Object.values(values)].join(' '),
    useI18n: () => ({ locale: shallowRef(locale) }),
    useFormats: () => shallowRef(locale === 'de' ? 'de-DE' : 'en-GB'),
  })) {
    vi.stubGlobal(name, value);
  }
  return () => {
    mounted?.unmount();
    mounted = undefined;
    dismissNotices();
    vi.unstubAllGlobals();
  };
});

it.each([
  ['en', 'en', '1,200'],
  ['de', 'de', '1.200'],
  ['a language without texts', 'en', '1,200'],
])(
  'SPR-05 AK1: with the page in %s should write and say the votes as this person reads them',
  async (language, spoken, count) => {
    locale = language;

    await ready();

    expect(sourceGiven().votes.get('note')).toEqual({
      ...{ text: count, alternative: { text: 'exporting.votes 1200', language: spoken } },
    });
  },
);

it('SVE-05 AK1: with several frames as pictures should save a file for each, named after board and frame', async () => {
  const { save, working } = await ready();

  const isSaved = await save('png', drawings('Ideas', 'Plan'), look);

  expect(isSaved).toBe(true);
  expect(savedNames()).toEqual(['Tool wall Ideas.png', 'Tool wall Plan.png']);
  expect(notices.value[0]?.text).toBe('exporting.finished');
  expect(working.value).toBeNull();
});

it('SVE-06 AK1: with several frames as PDF should save one file with the name of the board', async () => {
  const { save } = await ready();

  await save('pdf', drawings('Ideas', 'Plan'), look);

  expect(savedNames()).toEqual(['Tool wall.pdf']);
  expect(loadPeople).not.toHaveBeenCalled();
});

it('SVE-07 AK1: with a table should name who is in charge, and nobody whose name is not known', async () => {
  create.mockImplementation(() =>
    Promise.resolve(
      new Blob([
        sourceGiven().writeTable([card, { ...card, props: { ...card.props, assignee: 'gone' } }]),
      ]),
    ),
  );
  const { save } = await ready();

  await save('csv', drawings(null), look);

  const [content] = vi.mocked(saveFile).mock.lastCall ?? [];
  const [, first, second] = ((await content?.text()) ?? '').split('\r\n');
  expect(first).toContain('"Mira Sandhoff"');
  expect(second).not.toContain('Mira');
});

it('SVE-07 AK1: with only a table to save should make a file of its rows and columns', async () => {
  const props = tableOf(1, 2, () => crypto.randomUUID());
  const table = boardObject('table', props);
  const [row] = rowsOf(table.props);
  const [left] = columnsOf(table.props);
  if (row === undefined || left === undefined) throw new Error('It has two cells.');
  const { save } = await ready();
  const written = withTexts(table, { [cellField(row.id, left.id)]: '=1+1' });

  await save('csv', drawings(null), look, written);

  const [content, name] = vi.mocked(saveFile).mock.lastCall ?? [];
  await expect(content?.text()).resolves.toBe(`"'=1+1",""\r\n`);
  expect([name, content?.type]).toEqual(['Tool wall.csv', 'text/csv']);
  expect(create).not.toHaveBeenCalled();
});

it('SVE-05 AK2: with a file being made should start no second one', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValueOnce(making.promise);
  const { save, working } = await ready();
  const first = save('png', drawings(null), look);

  const second = await save('svg', drawings(null), look);

  expect([second, working.value]).toEqual([false, 'png']);
  making.resolve(new Blob());
  await expect(first).resolves.toBe(true);
  expect(create).toHaveBeenCalledOnce();
});

it('SVE-05 AK1: with nothing to draw should save nothing', async () => {
  const { save } = await ready();

  await expect(save('png', [], look)).resolves.toBe(false);

  expect(saveFile).not.toHaveBeenCalled();
});

it('WRK-12 AK1: with the dialog closed while an empty board is drawn should not go on saying that a file is coming', async () => {
  const drawing = Promise.withResolvers<Drawing[]>();
  const { save } = await ready();
  const saving = save('png', () => drawing.promise, look);
  mounted?.unmount();
  mounted = undefined;
  const meanwhile = notices.value.map(({ text }) => text);

  drawing.resolve([]);

  await expect(saving).resolves.toBe(false);
  expect([meanwhile, notices.value]).toEqual([['exporting.working'], []]);
});

it('WRK-12 AK1: with a board that cannot be drawn should say so', async () => {
  const failure = new Error('no room');
  const { save, hasFailed } = await ready();

  await expect(save('png', () => Promise.reject(failure), look)).resolves.toBe(false);

  expect(hasFailed.value).toBe(true);
  expect(reported).toHaveBeenCalledExactlyOnceWith(failure);
});

it('SVE-05 AK2: with a file that fails should say so and allow another attempt', async () => {
  const failure = new Error('too large');
  create.mockRejectedValueOnce(failure);
  const { save, hasFailed } = await ready();
  const first = await save('png', drawings(null), look);
  const hadFailed = hasFailed.value;

  const second = await save('png', drawings(null), look);

  expect([first, hadFailed]).toEqual([false, true]);
  expect(reported).toHaveBeenCalledExactlyOnceWith(failure);
  expect([second, hasFailed.value]).toEqual([true, false]);
});

it('SVE-05 AK2: with fonts that cannot be loaded should say so and save nothing', async () => {
  openExport.mockRejectedValue(new Error('no font'));
  const { result } = mount();
  await vi.waitUntil(() => result.hasFailed.value);

  await expect(result.save('png', drawings(null), look)).resolves.toBe(false);

  expect(saveFile).not.toHaveBeenCalled();
});

it('with the dialog closed before the export is open should close it at once', async () => {
  const opening = Promise.withResolvers<Partial<OpenedExport>>();
  openExport.mockReturnValue(opening.promise);
  const { result, unmount } = mount();
  unmount();
  mounted = undefined;

  opening.resolve({ create, close });
  await vi.waitUntil(() => close.mock.calls.length > 0);

  expect(result.source.value).toBeNull();
});

it('WRK-13 AK2: with something hidden while the export is open should open another one without it', async () => {
  const { source } = await ready();
  const before = source.value;
  openExport.mockResolvedValue({ create, close });

  view.value = viewOf(card);
  await vi.waitUntil(() => source.value !== null && source.value !== before);

  expect([...sourceGiven().view.ids()]).toEqual(['card']);
  expect(openExport).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledOnce();
});

it('WRK-04 AK14: with names protected while the export is open should let go of what names people', async () => {
  const { source } = await ready();
  openExport.mockReturnValue(Promise.withResolvers<Partial<OpenedExport>>().promise);

  mayName.value = false;
  await nextTick();

  expect(source.value).toBeNull();
  expect(openExport).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledOnce();
});

it('WRK-13 AK2: with something hidden before the export is open should not use the outdated one', async () => {
  const outdated = Promise.withResolvers<Partial<OpenedExport>>();
  openExport.mockReturnValueOnce(outdated.promise);
  const { result } = mount();
  view.value = viewOf(card);
  await vi.waitUntil(() => result.source.value !== null);
  const current = result.source.value;

  outdated.resolve({ create, close });
  await vi.waitUntil(() => close.mock.calls.length > 0);

  expect(result.source.value).toBe(current);
});

it('WRK-13 AK2: with something added while the export opens and hidden later should never have it', async () => {
  const objects = new Map([card, note].map((object) => [object.id, object]));
  view.value = { size: 2, get: (id) => objects.get(id), ids: () => objects.keys() };
  const { result } = mount();

  objects.set('later', { ...note, id: 'later' });
  await vi.waitUntil(() => result.source.value !== null);

  expect([...sourceGiven().view.ids()]).toEqual(['card', 'note']);
});

it('SVE-05 AK2: with the dialog closed after another export has opened beside a file should close both', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save, source } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  const closeNext = vi.fn<() => void>();
  openExport.mockResolvedValue({ create, close: closeNext });
  view.value = viewOf(card);
  await vi.waitUntil(() => openExport.mock.calls.length === 2 && source.value !== null);
  mounted?.unmount();
  mounted = undefined;

  making.resolve(new Blob());
  await saving;

  expect(close).toHaveBeenCalledOnce();
  expect(closeNext).toHaveBeenCalledOnce();
});

it('SVE-05 AK2: with more on the board while the export is open should leave it as it was', async () => {
  const { source } = await ready();
  const before = source.value;

  view.value = viewOf(card, note, { ...note, id: 'later' });
  await nextTick();

  expect(source.value).toBe(before);
  expect(openExport).toHaveBeenCalledOnce();
});

it('SVE-05 AK2: with the dialog closed while a file is made should say so and still save it', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  mounted?.unmount();
  mounted = undefined;
  const meanwhile = [notices.value.map(({ text }) => text), close.mock.calls.length];

  making.resolve(new Blob());

  await expect(saving).resolves.toBe(true);
  expect(meanwhile).toEqual([['exporting.working'], 0]);
  expect(savedNames()).toEqual(['Tool wall.png']);
  expect(notices.value.map(({ text }) => text)).toEqual(['exporting.finished']);
  expect(close).toHaveBeenCalledOnce();
});

it('SVE-05 AK2: with a file that fails after the dialog has closed should say so', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  mounted?.unmount();
  mounted = undefined;

  making.reject(new Error('too large'));

  await expect(saving).resolves.toBe(false);
  expect(notices.value.map(({ text }) => text)).toEqual(['exporting.failed']);
  expect(close).toHaveBeenCalledOnce();
});

it('ZUG-03 AK1: with the person signed out while a file is made should leave no file behind', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  mounted?.unmount();
  mounted = undefined;
  signIn('jonas');

  making.resolve(new Blob());

  await expect(saving).resolves.toBe(false);
  expect(saveFile).not.toHaveBeenCalled();
  expect(notices.value).toEqual([]);
});
