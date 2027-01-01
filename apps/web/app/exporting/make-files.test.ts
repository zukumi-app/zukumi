import type { Drawing, ExportTarget } from '@zukumi/engine/export';
import { tableOf, type DocumentView } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { saveFile } from '../api/save-file';
import { boardObject, viewOf } from '../board/test-support';
import { makeFiles, type ExportWish, type FileMaker, type FileSource } from './make-files';
import { stillNow } from './still-board';

vi.mock('../api/save-file');

const card = boardObject('card', {}, { id: 'card' });
const note = boardObject('note', {}, { id: 'note' });
const whole = viewOf(card, note);
const frames = (...names: string[]) =>
  names.map((frame): ExportTarget => ({ type: 'frame', frame }));
const drawingOf = (target: ExportTarget): Drawing => ({
  title: target.type === 'frame' ? target.frame : null,
  view: { x: 0, y: 0, width: 1, height: 1 },
  ...{ groups: [], reading: [], order: [] },
});

const create = vi.fn<FileMaker['create']>();
const draw = vi.fn<FileMaker['draw']>();
const close = vi.fn<() => void>();
const open = vi.fn<FileSource['open']>();
const learnNames = vi.fn<FileSource['learnNames']>();
let now: DocumentView;
let mayName: boolean;
let mayExport: boolean;
const source: FileSource = {
  ...{ name: 'Tool wall', open, learnNames },
  view: () => now,
  mayName: () => mayName,
  mayExport: () => mayExport,
};

function make(wish: Partial<ExportWish> = {}): Promise<boolean> {
  const begun = { opened: { create, draw, close }, still: stillNow(now, mayName) };
  return makeFiles(source, begun, {
    ...{ format: 'pdf', targets: [{ type: 'board' }], table: null },
    look: { scale: 1, scheme: 'light', background: true, notePaper: 'flat' },
    ...wish,
  });
}

/** The next file is outdated by the time it is there. */
function changeMeanwhile(change: () => void): void {
  create.mockImplementationOnce(() => {
    change();
    return Promise.resolve(new Blob(['outdated']));
  });
}
const hide = (): void => {
  now = viewOf(card);
};
const saved = () =>
  Promise.all(
    vi.mocked(saveFile).mock.calls.map(async ([content, name]) => [name, await content.text()]),
  );

beforeEach(() => {
  vi.clearAllMocks();
  now = whole;
  mayName = true;
  mayExport = true;
  create.mockReset().mockImplementation((format) => Promise.resolve(new Blob([format])));
  draw.mockReset().mockImplementation((targets) => Promise.resolve(targets.map(drawingOf)));
  open.mockReset().mockResolvedValue({ create, draw, close });
  learnNames.mockReset().mockResolvedValue();
});

it('SVE-05 AK2: with something added meanwhile should make the file only once', async () => {
  changeMeanwhile(() => {
    now = viewOf(card, note, { ...note, id: 'later' });
  });

  await expect(make()).resolves.toBe(true);

  await expect(saved()).resolves.toEqual([['Tool wall.pdf', 'outdated']]);
  expect(open).not.toHaveBeenCalled();
});

it('WRK-13 AK2: with something hidden meanwhile should save only a file without it', async () => {
  changeMeanwhile(hide);

  await expect(make()).resolves.toBe(true);

  await expect(saved()).resolves.toEqual([['Tool wall.pdf', 'pdf']]);
  expect([...(open.mock.lastCall?.[0].ids() ?? [])]).toEqual(['card']);
  expect(close).toHaveBeenCalledOnce();
});

it('WRK-04 AK14: with names protected meanwhile should ask again who may be named in a table', async () => {
  changeMeanwhile(() => {
    mayName = false;
  });

  await make({ format: 'csv' });

  await expect(saved()).resolves.toEqual([['Tool wall.csv', 'csv']]);
  expect(learnNames).toHaveBeenCalledTimes(2);
});

it('WRK-13 AK2: with something hidden before the second picture is there should save each once', async () => {
  create.mockResolvedValueOnce(new Blob(['first']));
  changeMeanwhile(hide);

  await make({ format: 'png', targets: frames('Ideas', 'Plan') });

  await expect(saved()).resolves.toEqual([
    ['Tool wall Ideas.png', 'first'],
    ['Tool wall Plan.png', 'png'],
  ]);
});

it('WRK-13 AK2: with something hidden before each of two pictures is there should close what it opened', async () => {
  changeMeanwhile(hide);
  create.mockResolvedValueOnce(new Blob(['first']));
  changeMeanwhile(() => {
    now = viewOf();
  });

  await make({ format: 'png', targets: frames('Ideas', 'Plan') });

  expect(open).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(2);
});

it('WRK-13 AK2: with something hidden again while the file is made once more should save nothing', async () => {
  changeMeanwhile(hide);
  changeMeanwhile(() => {
    now = viewOf();
  });

  await expect(make()).rejects.toThrow('once more');

  expect(saveFile).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});

it('WRK-13 AK2: with a table hidden before its file is there should save nothing', async () => {
  const table = boardObject(
    'table',
    tableOf(1, 1, () => crypto.randomUUID()),
  );
  now = viewOf(card, table);
  draw.mockImplementationOnce((targets) => {
    hide();
    return Promise.resolve(targets.map(drawingOf));
  });
  draw.mockResolvedValue([]);

  await expect(make({ format: 'csv', table })).rejects.toThrow('Nothing is left');

  expect(saveFile).not.toHaveBeenCalled();
});

it('ZUG-11 AK2: with the right taken away before the second picture is there should save only the first', async () => {
  create.mockResolvedValueOnce(new Blob(['first']));
  changeMeanwhile(() => {
    mayExport = false;
    hide();
  });

  await expect(make({ format: 'png', targets: frames('Ideas', 'Plan') })).resolves.toBe(false);

  await expect(saved()).resolves.toEqual([['Tool wall Ideas.png', 'first']]);
  expect(open).not.toHaveBeenCalled();
});
