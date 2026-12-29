import {
  createPictureTools,
  measureWith,
  toPdf,
  toPng,
  toSheetPicture,
  toSvg,
  type CanvasTools,
  type Drawing,
  type PdfOptions,
  type PictureOptions,
  type PicturePart,
  type PngOptions,
  type Sheet,
  type SvgOptions,
  type TextFacts,
} from '@zukumi/engine/export';
import type { Id } from '@zukumi/model';
import type { Given, Handlers, Taken } from '../worker/protocol';
import { embeddedFonts, type FontFile } from './font-files';
import { pictureAddress } from './picture-address';

/** What shall come of the drawings. Without a page nobody can print, so sheets become pictures. */
export type Wish =
  | { readonly format: 'png'; readonly options: PngOptions }
  | { readonly format: 'pdf'; readonly options: PdfOptions }
  | { readonly format: 'svg'; readonly options: Omit<SvgOptions, 'pictureOf' | 'fonts' | 'view'> }
  | {
      readonly format: 'sheets';
      readonly options: PictureOptions;
      /** Each with the place of its drawing in the list. */
      readonly sheets: readonly (Omit<Sheet, 'drawing'> & { readonly drawing: number })[];
    };

interface DrawJob {
  readonly takes: {
    readonly wish: Wish;
    readonly drawings: readonly Omit<Drawing, 'groups'>[];
    readonly facts: TextFacts;
    readonly fonts: readonly FontFile[];
    /** Null for one that could not be loaded. They are used up. */
    readonly images: ReadonlyMap<Id, ImageBitmap | null>;
  };
  readonly takesItem: { readonly drawing: number; readonly group: Drawing['groups'][number] };
  readonly gives: null;
  /** The file, or one picture for each sheet. */
  readonly givesItem: Blob;
}

export interface DrawingJobs {
  readonly draw: DrawJob;
}

/** Where the work happens. */
interface Place {
  readonly document: CanvasTools['document'];
  readonly addFonts: (files: readonly FontFile[]) => Promise<void>;
}

export function drawingHandlers(place: Place): Handlers<DrawingJobs> {
  return {
    draw: async (taken, report): Promise<Given<DrawJob>> => {
      const { images, fonts } = taken.content;
      try {
        await place.addFonts(fonts);
        return { content: null, items: await filesOf(taken, place.document, report) };
      } finally {
        for (const image of images.values()) image?.close();
      }
    },
  };
}

async function filesOf(
  { content, items }: Taken<DrawJob>,
  document: Place['document'],
  report: (share: number) => void,
): Promise<Blob[]> {
  const { wish, images, fonts, facts } = content;
  const drawings = withGroups(content.drawings, items);
  const [first] = drawings;
  if (first === undefined) throw new Error('There is nothing to draw.');
  const tools: CanvasTools = { document, images, measure: measureWith(document, facts) };
  switch (wish.format) {
    case 'png':
      return [await toPng(first, wish.options, tools)];
    case 'pdf':
      return [await toPdf(drawings, wish.options, createPictureTools(wish.options, tools))];
    case 'svg': {
      const addresses = await addressesOf(first, images, document);
      const svg = toSvg(first.groups, {
        ...wish.options,
        view: first.view,
        fonts: embeddedFonts(fonts),
        pictureOf: (picture) => addresses.get(keyOf(picture)) ?? null,
      });
      return [new Blob([svg], { type: 'image/svg+xml' })];
    }
    case 'sheets': {
      const pictures: Blob[] = [];
      for (const { drawing: index, ...sheet } of wish.sheets) {
        const drawing = drawings[index];
        if (drawing === undefined) throw new Error('A sheet needs its drawing.');
        pictures.push(await toSheetPicture({ ...sheet, drawing }, wish.options, tools));
        report(pictures.length / wish.sheets.length);
      }
      return pictures;
    }
  }
}

function withGroups(
  drawings: DrawJob['takes']['drawings'],
  items: readonly DrawJob['takesItem'][],
): Drawing[] {
  const groups = Map.groupBy(items, ({ drawing }) => drawing);
  return drawings.map((drawing, index) => ({
    ...drawing,
    groups: (groups.get(index) ?? []).map(({ group }) => group),
  }));
}

async function addressesOf(
  { groups }: Drawing,
  images: ReadonlyMap<Id, ImageBitmap | null>,
  document: Place['document'],
): Promise<Map<string, string>> {
  const addresses = new Map<string, string>();
  // One after the other, because each needs a canvas of its size.
  for (const item of groups.flatMap(({ items }) => items)) {
    if (item.type !== 'image' || addresses.has(keyOf(item))) continue;
    const image = images.get(item.media) ?? null;
    if (image === null) continue;
    addresses.set(keyOf(item), await pictureAddress(image, item.crop, document));
  }
  return addresses;
}

function keyOf({ media, crop }: PicturePart): string {
  return [media, crop.x, crop.y, crop.width, crop.height].join(' ');
}
