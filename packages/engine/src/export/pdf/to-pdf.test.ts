import { emptyTextField, type BoardObject, type Mark, type RichText } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import {
  looseObject,
  mixed,
  richText,
  TestDocument,
  testMeasure,
  testObject,
} from '../../test-support.ts';
import { BoardDrawing, type Drawing, type ExportTarget } from '../drawing.ts';
import type { PictureTools } from './page-painter.ts';
import type { PdfPicture } from './resources.ts';
import { decoded, entry, PdfReader } from './test-support.ts';
import { type PdfOptions, toPdf } from './to-pdf.ts';
import { range } from '../../range.ts';

const picture: PdfPicture = {
  width: 1,
  height: 1,
  colors: { type: 'rgb', bytes: new Uint8Array(3) },
  alpha: null,
};

function toolsWith(change: Partial<PictureTools> = {}): PictureTools {
  return {
    widthOf: (characters) => characters.length / 2,
    drawSnippet: () => ({ picture, margin: 0 }),
    drawImage: () => Promise.resolve(picture),
    drawEmoji: () => picture,
    ...change,
  };
}

async function drawingsOf(
  targets: readonly ExportTarget[],
  objects: readonly BoardObject[],
): Promise<Drawing[]> {
  const board = new BoardDrawing(new TestDocument(...objects), {
    text: { measure: testMeasure, splitWord: () => [] },
    language: 'de',
    personName: () => null,
    describe: ({ kind }) => ({ text: `Ein ${kind}`, language: 'en' }),
    onError: (error) => {
      throw error;
    },
  });
  const drawn = await Promise.all(targets.map((target) => board.draw(target)));
  return drawn.filter((drawing) => drawing !== null);
}

async function write(
  objects: readonly BoardObject[],
  {
    targets = [{ type: 'board' }],
    tools = toolsWith(),
    ...options
  }: Partial<PdfOptions> & { targets?: ExportTarget[]; tools?: PictureTools } = {},
): Promise<PdfReader> {
  const usual = { scheme: 'light', notePaper: 'flat', background: true } as const;
  const blob = await toPdf(
    await drawingsOf(targets, objects),
    { title: 'Plan', language: 'de', ...usual, ...options },
    tools,
  );
  return PdfReader.open(blob);
}

function text(id: string, ...parts: [string, ...Mark[]][]): BoardObject {
  const object = testObject(id, 'text', { width: 800 });
  const content: RichText = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: parts.map(([part, ...marks]) => ({ type: 'text', text: part, marks })),
      },
    ],
  };
  const [field] = Object.values(object.texts);
  if (field === undefined) throw new Error('This kind has a text');
  return { ...object, texts: { text: { ...field, content } } };
}

const frame = (id: string, x: number, title: string): BoardObject =>
  testObject(id, 'frame', { x, width: 400, height: 200, order: `V${id}` }, title);

async function contentOf(pdf: PdfReader): Promise<string> {
  return pdf.stream(entry(pdf.ofType('Page')[0] ?? '', 'Contents'));
}

describe('pages', () => {
  it('SVE-06 AK1: with two frames should make a page as large as each of them', async () => {
    const pdf = await write([frame('a', 0, 'Eins'), frame('b', 1000, 'Zwei')], {
      targets: [
        { type: 'frame', frame: 'b' },
        { type: 'frame', frame: 'a' },
      ],
    });

    const pages = pdf.ofType('Page');
    expect(pages.map((page) => entry(page, 'MediaBox'))).toEqual([
      '[0 0 300 150]',
      '[0 0 300 150]',
    ]);
    expect(pdf.ofType('Pages')[0]).toContain('/Count 2');
  });

  it('SVE-06 AK1: without frames should put the whole board on one page', async () => {
    const pdf = await write([
      testObject('a', 'note', { x: 0 }),
      testObject('b', 'note', { x: 2000 }),
    ]);

    expect(pdf.ofType('Page')).toHaveLength(1);
  });

  it('SVE-06 AK1: with a huge board should stay within what programs can show', async () => {
    const pdf = await write([
      testObject('a', 'note', { x: 0 }),
      testObject('b', 'note', { x: 90_000 }),
    ]);

    expect(entry(pdf.ofType('Page')[0] ?? '', 'MediaBox')).toMatch(/^\[0 0 14400 /);
  });

  it('SVE-06 AK2: with titles of frames should offer them to jump to', async () => {
    const pdf = await write([frame('a', 0, 'Übersicht')], {
      targets: [{ type: 'frame', frame: 'a' }],
    });

    const list = pdf.object(entry(pdf.ofType('Catalog')[0] ?? '', 'Outlines'));
    const title = entry(pdf.object(entry(list, 'First')), 'Title');
    expect(decoded(title)).toBe('Übersicht');
  });
});

it('SVE-06 AK1: with letters of several languages should yield the same characters', async () => {
  const pdf = await write([text('a', ['Straße, Übung, Łódź: 5 €'])]);

  const [page = ''] = pdf.ofType('Page');
  expect(await pdf.textOf(page)).toBe('Straße, Übung, Łódź: 5 €\n');
});

it('OBJ-04 AK22: with several texts along a connector should write each at its angle', async () => {
  const caption = '00000000-0000-4000-8000-000000000001';
  const free = (y: number) => ({ object: null, anchor: null, x: 0, y });
  const place = { [`captions/${caption}`]: { at: 0.2, offset: 0 } };
  const ends = { start: free(400), end: free(0), route: 'straight', textDirection: 'along' };
  const connector = looseObject('c', 'connector', { ...ends, ...place }, 'Mitte');
  const [main] = Object.values(connector.texts);
  const [start] = Object.values(text('t', ['Anfang']).texts);
  if (main === undefined || start === undefined) throw new Error('Both have a text');
  const texts = { text: main, [`caption/${caption}`]: start };

  const pdf = await write([{ ...connector, texts }]);

  const [page = ''] = pdf.ofType('Page');
  expect(await pdf.textOf(page)).toBe('Anfang\nMitte\n');
  const drawing = await pdf.stream(entry(page, 'Contents'));
  expect(drawing.match(/^0 -1 1 0 \S+ \S+ cm$/gm)).toHaveLength(2);
});

it('OBJ-04 AK21: with one text of a connector looking different should write only this one so', async () => {
  const ends = {
    start: { object: null, anchor: null, x: 0, y: 400 },
    end: { object: null, anchor: null, x: 0, y: 0 },
  };
  const place = { at: 0.2, offset: 0, textDirection: 'along', fontSize: 40 };
  const caption = '00000000-0000-4000-8000-000000000001';
  const look = { ...ends, route: 'straight', fontSize: 16, [`captions/${caption}`]: place };
  const connector = looseObject('c', 'connector', look, 'Mitte');
  const texts = {
    ...connector.texts,
    [`caption/${caption}`]: { ...emptyTextField('c'), content: richText('Anfang') },
  };

  const pdf = await write([{ ...connector, texts }]);

  const [page = ''] = pdf.ofType('Page');
  expect(await pdf.textOf(page)).toBe('Anfang\nMitte\n');
  const drawing = await pdf.stream(entry(page, 'Contents'));
  const sizes = [...drawing.matchAll(/^(\S+) 0 0 -\S+ \S+ \S+ Tm$/gm)].map(([, size]) => size);
  expect(sizes).toEqual(['40', '16']);
  expect(drawing.match(/^0 -1 1 0 \S+ \S+ cm$/gm)).toHaveLength(1);
});

it('SVE-06 AK1: with more characters than one font may hold should keep them all', async () => {
  const letters = range(0x17f - 0xc0)
    .map((index) => String.fromCodePoint(0xc0 + index))
    .join('');
  const ascii = range(0x5e)
    .map((index) => String.fromCodePoint(0x21 + index))
    .join('');

  const pdf = await write([text('a', [ascii + letters])]);

  const [page = ''] = pdf.ofType('Page');
  expect((await pdf.textOf(page)).replaceAll('\n', '')).toBe(ascii + letters);
});

it.each([
  ['Arabic', 'مرحبا بالعالم'],
  ['Hebrew', 'שלום עולם'],
])('SVE-06 AK1: with %s should draw it and keep the text to be found', async (...[, content]) => {
  const drawSnippet = vi.fn<PictureTools['drawSnippet']>(() => ({ picture, margin: 0 }));

  const pdf = await write([text('a', [content])], { tools: toolsWith({ drawSnippet }) });

  const [page = ''] = pdf.ofType('Page');
  expect(await pdf.textOf(page)).toBe(`${content}\n`);
  expect(drawSnippet).toHaveBeenCalledOnce();
});

it('SVE-06 AK1: with an emoji among words should draw nothing but the emoji', async () => {
  const drawSnippet = vi.fn<PictureTools['drawSnippet']>(() => ({ picture, margin: 0 }));

  const pdf = await write([text('a', ['Los 🚀 geht es'])], { tools: toolsWith({ drawSnippet }) });

  const [page = ''] = pdf.ofType('Page');
  expect((await pdf.textOf(page)).replaceAll('\n', '')).toBe('Los 🚀 geht es');
  expect(drawSnippet.mock.calls.map(([{ line }]) => line.end - line.start)).toEqual([2]);
});

it('OBJ-01 AK3: with an emoji in bold text should draw it in the regular face', async () => {
  const drawSnippet = vi.fn<PictureTools['drawSnippet']>(() => ({ picture, margin: 0 }));

  await write([text('a', ['Los 🚀', { type: 'bold' }])], { tools: toolsWith({ drawSnippet }) });

  const faces = drawSnippet.mock.calls.flatMap(([{ line }]) =>
    line.parts.map(({ look }) => look.face),
  );
  expect(faces).toEqual(['regular']);
});

it('OBJ-01 AK3: with bold and italic words should use a font for each', async () => {
  const pdf = await write([
    text('a', ['eins '], ['zwei ', { type: 'bold' }], ['drei', { type: 'italic' }]),
  ]);

  const names = pdf.ofType('Font').map((font) => pdf.object(entry(font, 'FontDescriptor')));
  expect(names.map((name) => entry(name, 'FontWeight'))).toEqual(['450', '700', '450']);
  expect(names.map((name) => entry(name, 'ItalicAngle'))).toEqual(['0', '0', '-12']);
});

it('OBJ-01 AK3: with a mixed colour and larger characters should write them this way', async () => {
  const content = await contentOf(
    await write([
      text(
        'a',
        ['eins '],
        ['zwei', { type: 'color', attrs: { color: mixed('336699') } }],
        ['drei', { type: 'size', attrs: { share: 2 } }],
      ),
    ]),
  );

  expect(content).toMatch(/^0\.2 0\.4 0\.6 rg$/m);
  const sizes = [...content.matchAll(/^([\d.]+) .* Tm$/gm)].map(([, size]) => Number(size));
  expect(Math.max(...sizes) / Math.min(...sizes)).toBeCloseTo(2);
});

it('OBJ-01 AK3: with a link should make its characters lead there', async () => {
  const href = 'https://example.org/a?b=(1)';
  const pdf = await write([text('a', ['Mehr ', { type: 'link', attrs: { href } }])]);

  const digits = /\/URI <(\w+)>/.exec(pdf.ofType('Annot')[0] ?? '')?.[1];
  const bytes = digits?.match(/../g)?.map((byte) => Number.parseInt(byte, 16)) ?? [];
  expect(String.fromCharCode(...bytes)).toBe(href);
});

it('SVE-05 AK4: with a text across the edge should contain neither the rest of it nor its links', async () => {
  const link = (href: string): Mark => ({ type: 'link', attrs: { href } });
  const line = text(
    'a',
    ['Hier', link('https://example.org/in')],
    [' geheim', link('https://example.org/out')],
  );

  const pdf = await write([line], {
    targets: [{ type: 'area', area: { x: 0, y: 0, width: 45, height: 100 } }],
  });

  const [page = ''] = pdf.ofType('Page');
  expect((await pdf.textOf(page)).trim()).toBe('Hier');
  expect(pdf.ofType('Annot')).toHaveLength(1);
});

describe('structure', () => {
  it('SVE-06 AK2, SPR-03 AK3: with a title and a language should name both', async () => {
    const pdf = await write([testObject('a', 'note')], { title: 'Größe „A“', language: 'de' });

    const catalog = pdf.ofType('Catalog')[0] ?? '';
    const info = pdf.object(entry(pdf.trailer, 'Info'));
    expect(decoded(entry(info, 'Title'))).toBe('Größe „A“');
    expect(entry(catalog, 'Lang')).toBe('(de)');
    expect(catalog).toContain('/DisplayDocTitle true');
  });

  it('SVE-06 AK2: with objects in another order of layers should list them as people read', async () => {
    const pdf = await write([
      testObject('a', 'note', { x: 0, y: 600, order: 'V1' }, 'zwei'),
      testObject('b', 'note', { x: 0, y: 0, order: 'V2' }, 'eins'),
    ]);

    const parts = pdf.ofType('StructElem').filter((element) => element.includes('/S /P '));
    expect(parts.map((part) => entry(part, 'K'))).toEqual(['[1]', '[0]']);
  });

  it('SVE-06 AK2: with a picture should say what it shows, in the language of these words', async () => {
    const pdf = await write([testObject('a', 'sticker')]);

    const figure = pdf.ofType('StructElem').find((element) => element.includes('/S /Figure')) ?? '';
    expect(decoded(entry(figure, 'Alt'))).toBe('Ein sticker');
    expect(entry(figure, 'Lang')).toBe('(en)');
  });

  it('SVE-06 AK2: with a background should mark it as decoration', async () => {
    const content = await contentOf(await write([testObject('a', 'note')], { background: true }));

    expect(content).toMatch(/\/Artifact BMC\n[\d. ]+ rg\n[-\d. ]+ re\nf\nEMC/);
  });
});

it('SVE-05 AK1: without a background should leave the page empty behind the objects', async () => {
  const content = await contentOf(await write([testObject('a', 'note')], { background: false }));

  expect(content).not.toContain('/Artifact');
});

it('SVE-05 AK1: with the dark scheme should use other colours', async () => {
  const note = testObject('a', 'note');

  const [light, dark] = await Promise.all(
    (['light', 'dark'] as const).map(async (scheme) => contentOf(await write([note], { scheme }))),
  );

  expect(light).not.toBe(dark);
});

it('NOT-14 AK5: with raised notes should bend the sheet and shade it', async () => {
  const note = testObject('a', 'note');

  const [flat, raised] = await Promise.all(
    (['flat', 'raised'] as const).map(async (notePaper) =>
      contentOf(await write([note], { notePaper })),
    ),
  );

  expect(flat).not.toMatch(/ sh$/m);
  expect(raised).toMatch(/^\/G1 sh$/m);
});

it('with a translucent object should let it shine through as a whole', async () => {
  const pdf = await write([testObject('a', 'shape', { opacity: 0.5 }, 'Halb')]);

  expect(await contentOf(pdf)).toMatch(/\/S1 gs\n\/X1 Do/);
  expect(pdf.object(entry(pdf.ofType('Page')[0] ?? '', 'Resources'))).toContain('/ca 0.5');
});

it('WRK-04 AK2: with the back of a hidden note should let its hatching shine through', async () => {
  const pdf = await write([testObject('a', 'hidden_sheet')]);

  expect(await contentOf(pdf)).toMatch(/^q\n\/S\d+ gs\n[^Q]*\nS\nQ$/m);
  expect(pdf.object(entry(pdf.ofType('Page')[0] ?? '', 'Resources'))).toContain('/ca 0.22');
});

it('SVE-05: with an image that cannot be loaded should keep its place as an area', async () => {
  const tools = toolsWith({ drawImage: () => Promise.resolve(null) });

  const pdf = await write([testObject('a', 'image', { width: 30, height: 20 })], { tools });

  expect(await contentOf(pdf)).toMatch(/^0 0 30 20 re$/m);
  expect(pdf.ofType('XObject')).toEqual([]);
});

it.each([
  ['light', ['/BM /Darken'], '/BM /Lighten'],
  ['dark', ['/BM /Lighten'], '/ca 0'],
] as const)(
  'OBJ-06 AK3: with a marker on a %s board should let through what lies below it',
  async (scheme, expected, unwanted) => {
    const stroke = { points: [0, 0, 1, 50, 0, 1], isMarker: true };
    const drawing: Drawing = {
      title: null,
      view: { x: 0, y: 0, width: 100, height: 100 },
      groups: [
        {
          object: 'a',
          matrix: [1, 0, 0, 1, 0, 0],
          bounds: { x: 0, y: 0, width: 50, height: 2 },
          opacity: 1,
          items: [
            {
              type: 'ribbon',
              points: new Float32Array(stroke.points),
              color: 'marker-yellow',
              isMarker: stroke.isMarker,
            },
          ],
        },
      ],
      reading: [],
      order: [],
    };
    const look = { scheme, notePaper: 'flat', background: false } as const;

    const blob = await toPdf([drawing], { title: 'Plan', language: 'en', ...look }, toolsWith());

    const pdf = await PdfReader.open(blob);
    const resources = pdf.object(entry(pdf.ofType('Page')[0] ?? '', 'Resources'));
    for (const part of expected) expect(resources).toContain(part);
    expect(resources).not.toContain(unwanted);
  },
);

it('WRK-04 AK2: with the sheet of a hidden note should contain no text at all', async () => {
  const pdf = await write([testObject('a', 'hidden_sheet')]);

  expect(await pdf.textOf(pdf.ofType('Page')[0] ?? '')).toBe('');
  expect(pdf.ofType('Font')).toEqual([]);
});
