import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { expect, type Page } from '@playwright/test';
import { inBoardMenu, leaveFirstNote, objectOn, openBoardPage } from '../board-page.ts';
import { colorAt, difference, type Color } from '../pixels.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const picture = crypto.randomUUID();
const glass = crypto.randomUUID();
/** Red on the left and blue on the right, so that a wrong side or cut shows. */
const left: Color = [200, 60, 40];
const right: Color = [40, 90, 200];
/** Lets half of what lies below it through. */
const glassColor: Color = [40, 160, 90];
/** A straight line with a length of 200. */
const line = 'AAAAAAAAAACAAKAAAIAAoAAAgACgAACAAKAAAIAAoAAAgACgAACAAKAAAIAAoAAAgACgAACAAKAAAIA=';

const words = (text: string) => ({
  text: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
});
const box = {
  ...{ variant: 'rectangle', width: 100, height: 60, align: 'center' },
  ...{ stroke: 'none', strokeWidth: 2, strokeStyle: 'solid', opacity: 1 },
};
const uncut = { crop: { x: 0, y: 0, width: 1, height: 1 }, alternative: '' };

/** From bottom to top. The note comes first, because all places count from its corner. */
const contents: readonly (readonly [
  kind: string,
  x: number,
  y: number,
  props: object,
  texts?: object,
])[] = [
  ['note', 0, 0, { format: 'normal', scale: 1, color: 'straw' }, words('Saw 🪚 漢字')],
  [
    'image',
    260,
    0,
    { media: picture, natural: { width: 200, height: 100 }, width: 200, height: 100, ...uncut },
  ],
  ['shape', 260, 170, { ...box, height: 90, fill: 'sky' }],
  [
    'image',
    310,
    170,
    { media: glass, natural: { width: 100, height: 100 }, width: 100, height: 100, ...uncut },
  ],
  ['stroke', 520, 50, { tool: 'pen', color: 'ink', width: 8, points: line }],
  ['shape', 520, 100, { ...box, fill: 'mint' }],
  ['stroke', 520, 130, { tool: 'marker', color: 'yellow', width: 24, points: line }],
  ['shape', 570, 200, { ...box, fill: 'sky' }],
  ['shape', 520, 195, { ...box, fill: 'salmon', stroke: 'ink', strokeWidth: 8, opacity: 0.5 }],
  ['sticker', 415, 115, { emoji: 'thumbs_up', size: 96 }],
];

/** Every place lies within an area of one colour. */
const spots: Readonly<Record<string, readonly [x: number, y: number]>> = {
  'the paper of a note': [20, 180],
  'the left half of a picture': [310, 50],
  'the right half of a picture': [410, 50],
  'a translucent picture over a shape': [335, 215],
  'a translucent picture over the board': [385, 215],
  'a line of the pen': [620, 50],
  'the marker over a shape': [570, 130],
  'the marker over the board': [670, 130],
  'a translucent shape over the board': [545, 230],
  'a translucent shape over another one': [595, 230],
  'the border of a translucent shape': [522, 230],
  'a sticker': [463, 170],
};

/** Free room the export leaves around everything. */
const margin = 24;
/** From the note to the lower edge of the translucent picture. */
const height = 270;

/** An invented picture, made in the browser. */
function painted(page: Page, width: number, ...stripes: readonly string[]): Promise<string> {
  return page.evaluate(
    async ([side, colors]) => {
      const canvas = new OffscreenCanvas(side, 100);
      const context = canvas.getContext('2d');
      colors.forEach((color, index) => {
        if (context === null) return;
        context.fillStyle = color;
        context.fillRect((index * side) / colors.length, 0, side / colors.length, 100);
      });
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    },
    [width, stripes] as const,
  );
}

const css = (color: Color, alpha = 1) => `rgb(${color.join(' ')} / ${String(alpha)})`;

/** Brings the contents onto the board and gives the colours it shows at the spots. */
async function fill(page: Page): Promise<ReadonlyMap<string, Color>> {
  await leaveFirstNote(page);
  const images = {
    [picture]: { type: 'image/png', data: await painted(page, 200, css(left), css(right)) },
    [glass]: { type: 'image/png', data: await painted(page, 100, css(glassColor, 0.5)) },
  };
  const objects = contents.map(([kind, x, y, props, texts = {}], index) => ({
    ...{ id: crypto.randomUUID(), kind, texts },
    props: { x, y, order: `V000${String(index).padStart(2, '0')}`, ...props },
  }));
  const file = { format: 'zukumi-board', version: 1, name: 'All', language: 'en' };
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  await page.getByLabel('File from Zukumi').setInputFiles({
    ...{ name: 'board.json', mimeType: 'application/json' },
    buffer: Buffer.from(JSON.stringify({ ...file, objects, images })),
  });
  await page.getByRole('button', { name: `Insert ${String(contents.length)} objects` }).click();
  await expect(page.getByRole('dialog', { name: 'Board as a file' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const note = await objectOn(page, /^Note, Straw: Saw/).boundingBox();
  if (note === null) throw new Error('The note is not to be seen');
  const zoom = note.width / 200;
  const shownAt = ([x, y]: readonly [number, number]) =>
    colorAt(page, note.x + x * zoom, note.y + y * zoom);
  // Pictures arrive after everything else.
  await expect
    .poll(async () => difference(await shownAt([310, 50]), left), { timeout: 15_000 })
    .toBeLessThan(8);
  const shown = new Map<string, Color>();
  for (const [name, spot] of Object.entries(spots)) shown.set(name, await shownAt(spot));
  return shown;
}

/**
 * Colours at places of the board, in a file or in what goes to the printer. Both show all of the board
 * with free room around it.
 */
function colorsIn(
  page: Page,
  source: Buffer | 'printed',
  places: readonly (readonly [number, number])[],
): Promise<Color[]> {
  const file = source === 'printed' ? null : source.toString('base64');
  return page.evaluate(
    async ([content, all, room, units]) => {
      // The page may load no addresses with contents in them, so the file goes another way.
      const shown =
        content === null
          ? document.querySelector<HTMLImageElement>('.print-sheets img')
          : await createImageBitmap(
              new Blob([Uint8Array.from(atob(content), (c) => c.charCodeAt(0))]),
            );
      if (shown === null) throw new Error('Nothing was printed');
      const isPrinted = 'naturalWidth' in shown;
      const [width, rows] = isPrinted
        ? [shown.naturalWidth, shown.naturalHeight]
        : [shown.width, shown.height];
      const context = new OffscreenCanvas(width, rows).getContext('2d', {
        willReadFrequently: true,
      });
      if (context === null) throw new Error('No canvas to read the picture with');
      context.drawImage(shown, 0, 0);
      const scale = isPrinted ? rows / (units + 2 * room) : 1;
      return all.map(([x, y]): [number, number, number] => {
        const [across, down] = [(x + room) * scale, (y + room) * scale];
        const [red = 0, green = 0, blue = 0] = context.getImageData(across, down, 1, 1).data;
        return [red, green, blue];
      });
    },
    [file, places, margin, height] as const,
  );
}

function expectSame(shown: ReadonlyMap<string, Color>, drawn: readonly Color[]): void {
  const different = [...shown].flatMap(([name, color], index) => {
    const found = drawn[index] ?? [0, 0, 0];
    return difference(color, found) < 10 ? [] : [{ name, board: color, file: found }];
  });
  expect(different).toEqual([]);
}

interface Embedded {
  readonly entries: string;
  readonly data: Buffer;
}

/** The streams of a document by the number of their object, unpacked unless they are pictures. */
function streamsOf(pdf: Buffer): ReadonlyMap<string, Embedded> {
  const text = pdf.toString('latin1');
  const found = [...text.matchAll(/(\d+) 0 obj\n(<<(?:(?!endobj).)*>>)\nstream\n/g)];
  return new Map(
    found.map(([whole, number = '', entries = ''], index) => {
      const start = (found[index]?.index ?? 0) + whole.length;
      const length = Number(/\/Length (\d+)/.exec(entries)?.[1]);
      const data = pdf.subarray(start, start + length);
      return [
        number,
        { entries, data: entries.includes('/FlateDecode') ? inflateSync(data) : data },
      ];
    }),
  );
}

/** How far each pixel of a picture lets things through, `null` for one that does not. */
function maskIn(streams: ReadonlyMap<string, Embedded>, { entries }: Embedded): Buffer | null {
  const number = /\/SMask (\d+) 0 R/.exec(entries)?.[1];
  return number === undefined ? null : (streams.get(number)?.data ?? null);
}

function isColourful({ data }: Embedded): boolean {
  for (let index = 0; index < data.length; index += 3) {
    const [red = 0, green = 0, blue = 0] = data.subarray(index, index + 3);
    if (Math.max(red, green, blue) - Math.min(red, green, blue) > 60) return true;
  }
  return false;
}

async function expectPhotos(page: Page, photos: readonly Embedded[]): Promise<void> {
  const corner = 10 - margin;
  const [opaque = [], translucentColors = []] = await Promise.all(
    photos.map(({ data }) =>
      colorsIn(page, data, [
        [corner, corner],
        [corner + 80, corner],
      ]),
    ),
  );
  // The second one is as light as the picture itself, only its mask lets something through.
  for (const [found, wanted] of [
    ...opaque.map((color) => [color, left] as const),
    ...translucentColors.map((color) => [color, glassColor] as const),
  ]) {
    expect(difference(found, wanted), `${String(found)} instead of ${String(wanted)}`).toBeLessThan(
      10,
    );
  }
}

if (needsServer) {
  test('SVE-05 AK1: with pictures, pen, marker and translucent things should draw them in the picture as on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'All'));
    const shown = await fill(page);
    await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
    const dialog = page.getByRole('dialog', { name: 'Export board' });
    await dialog.getByRole('radio', { name: 'Picture (PNG)' }).click();
    await dialog.getByRole('combobox', { name: 'Size' }).click();
    await page.getByRole('option', { name: /^1×/ }).click();
    await dialog.getByRole('checkbox', { name: 'With background' }).setChecked(true);
    await dialog.getByRole('checkbox', { name: '3D notes' }).setChecked(false);
    const saving = page.waitForEvent('download');

    await dialog.getByRole('button', { name: 'Download' }).click();

    const png = await readFile(await (await saving).path());
    expectSame(shown, await colorsIn(page, png, Object.values(spots)));
  });

  test('SVE-09 AK1: with pictures, pen, marker and translucent things should print them as on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    await mira.addInitScript(() => {
      globalThis.print = () => {
        document.documentElement.dataset['printed'] = '';
      };
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'All'));
    const shown = await fill(page);
    await page.keyboard.press('ControlOrMeta+p');
    const dialog = page.getByRole('dialog', { name: 'Print board' });
    await dialog.getByRole('radio', { name: 'Whole board' }).click();
    await dialog.getByRole('checkbox', { name: 'With background' }).setChecked(true);
    await dialog.getByRole('checkbox', { name: '3D notes' }).setChecked(false);

    await dialog.getByRole('button', { name: 'Print', exact: true }).click();

    await expect(page.locator('html[data-printed]')).toHaveCount(1);
    expectSame(shown, await colorsIn(page, 'printed', Object.values(spots)));
  });

  test('SVE-06 AK1: with pictures, emoji and letters the font does not have should show them in the document and keep the words', async ({
    signIn,
    baseURL,
  }, testInfo) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'All'));
    await fill(page);
    await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
    const dialog = page.getByRole('dialog', { name: 'Export board' });
    await dialog.getByRole('radio', { name: 'Document (PDF)' }).click();
    await dialog.getByRole('checkbox', { name: '3D notes' }).setChecked(false);
    const saving = page.waitForEvent('download');

    await dialog.getByRole('button', { name: 'Download' }).click();

    const pdf = await readFile(await (await saving).path());
    await testInfo.attach('document', { body: pdf, contentType: 'application/pdf' });
    const streams = streamsOf(pdf);
    const maskOf = (image: Embedded) => maskIn(streams, image);
    const images = [...streams.values()].filter(
      ({ entries }) => entries.includes('/Subtype /Image') && entries.includes('/DeviceRGB'),
    );

    const photos = images.filter(({ entries }) => entries.includes('/DCTDecode'));
    expect(photos).toHaveLength(2);
    await expectPhotos(page, photos);
    expect(photos.map((photo) => maskOf(photo) === null)).toEqual([true, false]);
    const [, translucent] = photos;
    const mask = translucent === undefined ? null : maskOf(translucent);
    expect(new Set([...(mask ?? [])].map((value) => Math.abs(value - 128) < 3))).toEqual(
      new Set([true]),
    );

    const drawn = images.filter((image) => !photos.includes(image));
    const colourful = drawn.filter(isColourful);
    // The emoji in the note, the letters behind it, and the sticker.
    expect(drawn).toHaveLength(3);
    expect(drawn.map((image) => Math.max(...new Set(maskOf(image) ?? [0])))).toEqual([
      255, 255, 255,
    ]);
    expect(colourful.length).toBeGreaterThanOrEqual(2);
    const meanings = [...streams.values()].map(({ data }) => data.toString('latin1')).join('\n');
    for (const character of ['🪚', '漢', '字']) {
      const code = Buffer.from(character, 'utf16le').swap16().toString('hex').toUpperCase();
      expect(meanings, `${character} can be found`).toContain(`<${code}>`);
    }
  });
}
