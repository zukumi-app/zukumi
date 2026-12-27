import type { Drawing } from '@zukumi/engine/export';
import {
  cellField,
  columnsOf,
  rowsOf,
  tableOf,
  type BoardDetails,
  type DocumentView,
  type PersonRef,
} from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { saveFile } from '../api/save-file';
import { boardObject, mountSetup, withTexts } from '../board/test-support';
import { dismissNotices, notices } from '../notice/notices';
import { BoardExport, type ExportSource } from './board-export';
import type { Look } from './choices';
import { useBoardExport, type ExportedBoard } from './use-board-export';

vi.mock('../api/save-file');
vi.mock('./board-export', () => ({ BoardExport: { open: vi.fn() } }));

const look: Look = { scale: 1, scheme: 'light', background: true, notePaper: 'flat' };
const card = { ...boardObject('card', { assignee: 'mira' }), id: 'card' };
const note = { ...boardObject('note'), id: 'note' };
const objects = new Map([card, note].map((object) => [object.id, object]));
const view: DocumentView = {
  size: objects.size,
  get: (id) => objects.get(id),
  ids: () => objects.keys(),
};
const mira: PersonRef = { id: 'mira', name: 'Mira Sandhoff', color: 'ocean', label: null };
const drawings = (...titles: (string | null)[]) => titles.map((title) => ({ title }) as Drawing);

const create = vi.fn<BoardExport['create']>();
const close = vi.fn();
const reported = vi.fn();
const loadPeople = vi.fn<ExportedBoard['loadPeople']>();
const openExport = vi.mocked(BoardExport.open);
let locale: string;
let mounted: ReturnType<typeof mountSetup<ReturnType<typeof useBoardExport>>> | undefined;

function mount() {
  mounted = mountSetup(() =>
    useBoardExport({
      board: { name: 'Tool wall', language: 'de' } as BoardDetails,
      ...{ view, votes: new Map([['note', 1200]]), loadPeople },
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
const savedNames = () => vi.mocked(saveFile).mock.calls.map(([, name]) => name);

beforeEach(() => {
  vi.clearAllMocks();
  locale = 'en';
  create.mockReset().mockImplementation((format) => Promise.resolve(new Blob([format])));
  openExport.mockReset().mockResolvedValue({ create, close } as unknown as BoardExport);
  loadPeople.mockReset().mockResolvedValue({ people: [mira] } as never);
  for (const [name, value] of Object.entries({
    ...{ computed, nextTick, onBeforeUnmount, onMounted, shallowRef, reportError: reported },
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
        sourceGiven().writeTable([
          card,
          { ...card, props: { ...card.props, assignee: 'gone' } } as never,
        ]),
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
  if (table.kind !== 'table') throw new Error('This is a table.');
  const [row] = rowsOf(table.props);
  const [left] = columnsOf(table.props);
  if (!row || !left) throw new Error('It has two cells.');
  const { save } = await ready();
  const written = withTexts(table, { [cellField(row.id, left.id)]: '=1+1' });

  await save('csv', drawings(null), look, written as typeof table);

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
  const opening = Promise.withResolvers<BoardExport>();
  openExport.mockReturnValue(opening.promise);
  const { result, unmount } = mount();
  unmount();
  mounted = undefined;

  opening.resolve({ create, close } as unknown as BoardExport);
  await vi.waitUntil(() => close.mock.calls.length > 0);

  expect(result.source.value).toBeNull();
});

it('with the dialog closed while a file is made should not report that its pictures are gone', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save, hasFailed } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  mounted?.unmount();
  mounted = undefined;

  making.reject(new DOMException('The image is closed', 'InvalidStateError'));

  await expect(saving).resolves.toBe(false);
  expect(hasFailed.value).toBe(false);
  expect(reported).not.toHaveBeenCalled();
});

it('with the dialog closed while a file is made should not save it any more', async () => {
  const making = Promise.withResolvers<Blob>();
  create.mockReturnValue(making.promise);
  const { save } = await ready();
  const saving = save('png', drawings(null), look);
  await vi.waitUntil(() => create.mock.calls.length > 0);
  mounted?.unmount();
  mounted = undefined;

  making.resolve(new Blob());

  await expect(saving).resolves.toBe(false);
  expect(saveFile).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});
