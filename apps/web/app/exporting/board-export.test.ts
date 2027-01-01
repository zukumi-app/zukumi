import type * as exportCode from '@zukumi/engine/export';
import type { Drawing, ExportTarget, Sheet } from '@zukumi/engine/export';
import type { DocumentView, Id } from '@zukumi/model';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { BoardExport, type ExportSource } from './board-export';
import type { Look } from './choices';
import { fontFiles } from './font-files';

type ExportCode = typeof exportCode;
const engine = vi.hoisted(() => ({
  draw: vi.fn(),
  createTextTools: vi.fn(),
  drawInTurns: vi.fn(),
  drawOn: vi.fn(),
  toPng: vi.fn(),
  toPdf: vi.fn(),
  toSvg: vi.fn<ExportCode['toSvg']>(),
  toSheetPicture: vi.fn<ExportCode['toSheetPicture']>(),
}));
// What needs the canvas or the fonts of a page. Everything that only calculates stays as it is.
vi.mock(import('@zukumi/engine/export'), async (original) => {
  const real = await original();
  return {
    ...real,
    ...engine,
    BoardDrawing: class extends real.BoardDrawing {
      override draw = engine.draw;
    },
    createPictureTools: vi.fn<ExportCode['createPictureTools']>(),
  };
});
vi.mock(import('@zukumi/engine'), () => ({ loadHyphenate: () => Promise.resolve(null) }));
vi.mock(import('./font-files'), () => ({
  fontFiles: vi.fn(() => Promise.resolve([])),
  embeddedFonts: () => '@font-face{}',
}));
vi.mock(import('./picture-address'), () => ({
  pictureAddress: () => Promise.resolve('data:image/png;base64,AA=='),
}));

const look: Look = { scale: 2, scheme: 'light', background: true, notePaper: 'flat' };
const board: ExportTarget = { type: 'board' };
const frame: ExportTarget = { type: 'frame', frame: 'frame' };
const drawImage = vi.fn();

type DrawItem = Drawing['groups'][number]['items'][number];
type Face = 'regular' | 'italic' | 'mono';

const image = (media: Id): DrawItem => ({
  ...{ type: 'image', media, width: 1, height: 1 },
  crop: { x: 0, y: 0, width: 1, height: 1 },
});
function words(fontSize: number, face: Face = 'regular'): DrawItem {
  const range = { start: 0, end: 3 };
  const run = { ...range, face, color: null, href: null, underline: false, strike: false };
  const line = {
    ...{ ...range, paragraph: 0, next: 3, hyphen: false, direction: 'ltr' as const },
    ...{ inset: 0, width: 30, pictures: [], marker: null },
    ...{ top: 0, height: 26, fontSize },
    parts: [{ ...range, look: run, isPicture: false, inset: 0, width: 30 }],
  };
  const layout = { fontSize, lineHeight: 26, offsetTop: 0, lines: [line], width: 30 };
  return {
    ...{ type: 'text', color: 'ink', x: 0, y: 0, scale: 1 },
    text: { paragraphs: ['Saw'], layout: { ...layout, overflows: false }, boxWidth: 100 },
  };
}

function drawing(items: DrawItem[] = [], more: Partial<Drawing> = {}): Drawing {
  const { view = { x: 0, y: 0, width: 400, height: 200 } } = more;
  const place = { matrix: [1, 0, 0, 1, 0, 0], bounds: view, opacity: 1 } as const;
  const groups = [{ object: 'a', ...place, items }];
  return { title: null, view, groups, reading: [], order: ['a'], ...more };
}

const objects = new Map(['a', 'b', 'c'].map((id) => [id, { ...boardObject('note'), id }]));
const view: DocumentView = {
  size: objects.size,
  get: (id) => objects.get(id),
  ids: () => objects.keys(),
};
const picture = () => ({ width: 1, height: 1, close: vi.fn<() => void>() });
const probe = { style: {}, setAttribute: vi.fn(), remove: vi.fn() };
const loadPicture = vi.fn<ExportSource['loadPicture']>();
const writeTable = vi.fn<ExportSource['writeTable']>();

const open = () =>
  BoardExport.open({
    ...{ view, name: 'Tool wall', language: 'de', votes: new Map(), loadPicture, writeTable },
    ...{
      personName: () => null,
      figureOf: () => null,
      readings: new Map(),
      describe: () => null,
      onError: vi.fn<() => void>(),
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  engine.createTextTools
    .mockReset()
    .mockResolvedValue({ measure: { baseline: () => 18, habits: {} } });
  engine.draw.mockReset().mockResolvedValue(drawing());
  loadPicture.mockReset().mockImplementation(() => Promise.resolve(picture()));
  vi.stubGlobal('document', {
    ...{ body: { append: vi.fn() }, styleSheets: [] },
    createElement: (name: string) =>
      name === 'canvas' ? { width: 0, height: 0, getContext: () => ({ drawImage }) } : probe,
  });
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('createImageBitmap', () => Promise.resolve(picture()));
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

describe('drawing', () => {
  it('SVE-05 AK1: with a part that is empty should leave it out', async () => {
    const full = drawing();
    engine.draw.mockResolvedValueOnce(null).mockResolvedValueOnce(full);

    const drawings = await (await open()).draw([frame, board]);

    expect(drawings).toEqual([full]);
  });

  it('SVE-05 AK1: with the same part chosen again should not draw it once more', async () => {
    const opened = await open();
    const [first] = await opened.draw([board]);

    const [second] = await opened.draw([board, frame]);

    expect(second).toBe(first);
    expect(engine.draw.mock.calls).toEqual([[board], [frame]]);
  });

  it('SVE-05 AK1: with one picture in two parts should load it once', async () => {
    engine.draw.mockResolvedValue(drawing([image('saw')]));
    const opened = await open();

    const drawings = await opened.draw([board, frame]);

    expect(loadPicture).toHaveBeenCalledExactlyOnceWith('saw');
    expect(opened.missingIn(drawings)).toBe(0);
  });

  it('SVE-05 AK2: with a picture that cannot be loaded should still draw and count it', async () => {
    engine.draw.mockResolvedValue(drawing([image('saw'), image('gone')]));
    loadPicture.mockImplementation((media) =>
      media === 'gone' ? Promise.reject(new Error('not found')) : Promise.resolve(picture()),
    );
    const opened = await open();

    const drawings = await opened.draw([board]);

    expect(drawings).toHaveLength(1);
    expect(opened.missingIn(drawings)).toBe(1);
  });
});

describe('drawing', () => {
  it('SVE-05 AK2: with a picture that takes too long should go on without it and free it later', async () => {
    vi.useFakeTimers();
    const [late, arrival] = [picture(), Promise.withResolvers<ImageBitmap>()];
    engine.draw.mockResolvedValue(drawing([image('slow')]));
    loadPicture.mockReturnValue(arrival.promise);
    const opened = await open();
    const drawn = opened.draw([board]);
    await vi.advanceTimersByTimeAsync(15_000);
    const missing = opened.missingIn(await drawn);

    arrival.resolve(late);
    await vi.advanceTimersByTimeAsync(0);

    expect(missing).toBe(1);
    expect(late.close).toHaveBeenCalledOnce();
  });

  it('SVE-05 AK2: with a picture back after it took too long should have it in the next drawing', async () => {
    vi.useFakeTimers();
    const arrival = Promise.withResolvers<ImageBitmap>();
    engine.draw.mockResolvedValue(drawing([image('slow')]));
    loadPicture.mockReturnValueOnce(arrival.promise).mockResolvedValue(picture());
    const opened = await open();
    const first = opened.draw([board]);
    await vi.advanceTimersByTimeAsync(15_000);
    await first;
    const whileAway = await opened.draw([board]);
    const missing = opened.missingIn(whileAway);
    arrival.resolve(picture());
    await vi.advanceTimersByTimeAsync(0);

    const again = await opened.draw([board]);

    expect(missing).toBe(1);
    expect(opened.missingIn(again)).toBe(0);
    expect(loadPicture).toHaveBeenCalledTimes(2);
  });
});

describe('preview', () => {
  it('SVE-05 AK2: with room for a preview should fill it as sharp as the screen is', async () => {
    const opened = await open();

    await opened.preview(document.createElement('canvas'), drawing(), look, 100);

    expect(engine.drawOn.mock.lastCall?.[2]).toEqual({
      ...look,
      ...{ width: 200, height: 100, scale: 0.5 },
    });
  });

  it('SVE-05 AK2: with a very flat drawing should keep at least one pixel', async () => {
    const flat = drawing([], { view: { x: 0, y: 0, width: 4000, height: 1 } });
    const opened = await open();

    await opened.preview(document.createElement('canvas'), flat, look, 100);

    expect(engine.drawOn.mock.lastCall?.[2]).toMatchObject({ width: 200, height: 1 });
  });

  it('SVE-05 AK2: with texts of several sizes should judge by the smallest one', async () => {
    const opened = await open();

    const points = opened.smallestText([drawing(), drawing([words(20), words(4)])]);

    expect(points).toBe(3);
    expect(opened.isHardToRead(points ?? 0)).toBe(true);
    expect(opened.smallestText([drawing()])).toBeNull();
  });

  it('SVE-05 AK1: with a drawing should offer three sizes with their pixels', async () => {
    const sizes = (await open()).sizesOf(drawing());

    expect(sizes).toEqual([
      { scale: 1, width: 400, height: 200 },
      { scale: 2, width: 800, height: 400 },
      { scale: 3, width: 1200, height: 600 },
    ]);
  });
});

describe('preview', () => {
  describe('with many objects', () => {
    const crowded = drawing();
    const many: Drawing = {
      ...crowded,
      groups: Array.from({ length: 501 }, () => crowded.groups).flat(),
    };

    it('Q-05: should show the preview once it is complete', async () => {
      const [target, drawn] = [
        document.createElement('canvas'),
        Promise.withResolvers<undefined>(),
      ];
      engine.drawInTurns.mockReturnValueOnce(drawn.promise);
      const opened = await open();
      const previewing = opened.preview(target, many, look, 100);
      const before = drawImage.mock.calls.length;

      drawn.resolve(undefined);
      await previewing;

      expect([before, drawImage.mock.calls.length]).toEqual([0, 1]);
      expect(target).toMatchObject({ width: 200, height: 100 });
    });

    it('Q-05: with another choice made meanwhile should only show the last one', async () => {
      const [target, first] = [
        document.createElement('canvas'),
        Promise.withResolvers<undefined>(),
      ];
      engine.drawInTurns.mockReturnValueOnce(first.promise);
      const opened = await open();
      const early = opened.preview(target, many, look, 100);
      await opened.preview(target, many, look, 200);

      first.resolve(undefined);
      await early;

      expect(drawImage).toHaveBeenCalledOnce();
      expect(target).toMatchObject({ width: 400, height: 200 });
    });

    it('Q-05: with the export closed meanwhile should say nothing about it', async () => {
      const [target, drawn] = [
        document.createElement('canvas'),
        Promise.withResolvers<undefined>(),
      ];
      engine.drawInTurns.mockReturnValueOnce(drawn.promise);
      const opened = await open();
      const previewing = opened.preview(target, many, look, 100);
      opened.close();

      drawn.reject(new DOMException('The image is closed', 'InvalidStateError'));

      await expect(previewing).resolves.toBeUndefined();
      expect(drawImage).not.toHaveBeenCalled();
    });
  });
});

describe('paper', () => {
  const wide = drawing([words(20)], { view: { x: 0, y: 0, width: 3000, height: 600 } });

  it.each([
    ['on a single sheet', false, 1],
    ['spread out', true, 3],
  ])(
    'SVE-09 AK2: with a wide board %s (%s) should need %i of them',
    async (_case, isSpread, count) => {
      const opened = await open();

      const sheets = opened.sheetsOf([wide], 'a4', isSpread);

      expect(sheets).toHaveLength(count);
    },
  );

  it('SVE-09 AK2: with a board spread over sheets should print its texts larger than on one', async () => {
    const opened = await open();
    const [one, several] = [false, true].map((isSpread) => opened.sheetsOf([wide], 'a4', isSpread));

    const sizes = [one, several].map((sheets = []) => opened.smallestPrintedText(sheets) ?? 0);

    expect(sizes[1]).toBeGreaterThan(sizes[0] ?? 0);
  });

  it('SVE-09 AK1: with a sheet should draw it with the pictures at hand', async () => {
    const drawn = drawing([image('saw')]);
    engine.draw.mockResolvedValue(drawn);
    const opened = await open();
    await opened.draw([board]);
    const size = { width: 1, height: 1 };
    const sheet: Sheet = { drawing: drawn, view: drawn.view, paper: size, picture: size };

    await opened.drawSheets([sheet], look);

    const tools = engine.toSheetPicture.mock.lastCall?.[2];
    expect([...(tools?.images.keys() ?? [])]).toEqual(['saw']);
  });
});

describe('files', () => {
  it('SVE-07 AK1: with an object on the border of two frames should have it once in the table', async () => {
    writeTable.mockReturnValue('table');
    const drawings = [
      drawing([], { order: ['a', 'b'] }),
      drawing([], { order: ['b', 'c', 'gone'] }),
    ];

    const file = await (await open()).create('csv', drawings, look);

    expect(writeTable.mock.lastCall?.[0].map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect([file.type, await file.text()]).toEqual(['text/csv', 'table']);
  });

  it.each([
    ['a frame', 'Ideas', 'Ideas'],
    ['the whole board', null, 'Tool wall'],
  ])('SVE-05 AK1: with %s as SVG should carry its name', async (_case, title, expected) => {
    engine.toSvg.mockReturnValue('<svg/>');

    const file = await (await open()).create('svg', [drawing([], { title })], look);

    expect(engine.toSvg.mock.lastCall?.[1]).toMatchObject({ title: expected, language: 'de' });
    expect([file.type, await file.text()]).toEqual(['image/svg+xml', '<svg/>']);
  });

  it('SVE-05 AK1: with pictures in an SVG should put them inside and leave a lost one blank', async () => {
    const drawn = drawing([image('saw'), image('gone')]);
    engine.draw.mockResolvedValue(drawn);
    loadPicture.mockImplementation((media) =>
      media === 'gone' ? Promise.reject(new Error('not found')) : Promise.resolve(picture()),
    );
    const opened = await open();
    await opened.draw([board]);

    await opened.create('svg', [drawn], look);

    const options = engine.toSvg.mock.lastCall?.[1];
    const crop = { x: 0, y: 0, width: 1, height: 1 };
    const addresses = ['saw', 'gone', 'never drawn'].map((media) =>
      options?.pictureOf({ media, crop }),
    );
    expect(addresses).toEqual(['data:image/png;base64,AA==', null, null]);
  });
});

describe('files', () => {
  it.each([
    ['only regular', 'regular', ['regular']],
    ['italic', 'italic', ['regular', 'italic']],
    ['a program with its', 'mono', ['regular', 'mono']],
  ] as const)(
    'SVE-05 AK1: with %s words in an SVG should embed the fonts for these',
    async (_name, face, needed) => {
      await (await open()).create('svg', [drawing([words(20, face)])], look);

      expect(vi.mocked(fontFiles).mock.lastCall?.[1]).toEqual(new Set(needed));
    },
  );

  it('SVE-05 AK1: with a PNG should draw the first part as chosen', async () => {
    const [first, file] = [drawing(), new Blob(['png'])];
    engine.toPng.mockResolvedValue(file);

    const created = await (await open()).create('png', [first, drawing()], look);

    expect(created).toBe(file);
    expect(engine.toPng.mock.lastCall?.slice(0, 2)).toEqual([first, look]);
  });

  it('SVE-06 AK1: with a PDF should hand over every page with the name and language of the board', async () => {
    const pages = [drawing(), drawing()];
    engine.toPdf.mockResolvedValue(new Blob(['pdf']));

    await (await open()).create('pdf', pages, look);

    const about = { ...look, title: 'Tool wall', language: 'de' };
    expect(engine.toPdf.mock.lastCall?.slice(0, 2)).toEqual([pages, about]);
  });

  it('SVE-05 AK1: with nothing to export should say so instead of making an empty file', async () => {
    await expect((await open()).create('png', [], look)).rejects.toThrow('nothing to export');
  });
});

describe('end', () => {
  it('with the export closed should free the pictures and leave nothing on the page', async () => {
    const saw = picture();
    engine.draw.mockResolvedValue(drawing([image('saw')]));
    loadPicture.mockResolvedValue(saw);
    const opened = await open();
    await opened.draw([board]);

    opened.close();

    expect(saw.close).toHaveBeenCalledOnce();
    expect(probe.remove).toHaveBeenCalledOnce();
  });

  it('with fonts that cannot be loaded should fail and leave nothing on the page', async () => {
    engine.createTextTools.mockRejectedValue(new Error('no font'));

    await expect(open()).rejects.toThrow('no font');

    expect(probe.remove).toHaveBeenCalledOnce();
  });
});
