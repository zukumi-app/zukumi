import type { Rgba } from '../../render/palette.ts';
import { array, decimal, dictionary, type PdfFile, type Ref } from './pdf-file.ts';
import type { Lettering } from './lettering.ts';
import { range } from '../../range.ts';

/** Pixels from the top left to the bottom right. */
export interface PdfPicture {
  readonly width: number;
  readonly height: number;
  readonly colors: { readonly type: 'rgb' | 'jpeg'; readonly bytes: Uint8Array<ArrayBuffer> };
  /** One byte for each pixel, null if nothing shines through. */
  readonly alpha: Uint8Array<ArrayBuffer> | null;
}

export type Blend = 'Normal' | 'Darken' | 'Lighten';

/** Large enough for every drawing, because the page cuts off what lies outside. */
const EVERYTHING = [-1e6, -1e6, 1e6, 1e6];

/** What the pages of a document share. They all use one list, so nothing gets into it twice. */
export class Resources {
  readonly ref: Ref;
  readonly lettering: Lettering;
  readonly #file: PdfFile;
  readonly #states = new Map<string, string>();
  readonly #drawings: Record<string, Ref> = {};
  readonly #shadings = new Map<string, string>();

  constructor(file: PdfFile, lettering: Lettering) {
    this.ref = file.reserve();
    this.lettering = lettering;
    this.#file = file;
  }

  /** Name of the settings for what shines through. */
  state(opacity: number, blend: Blend = 'Normal'): string {
    const settings = dictionary({ ca: opacity, CA: opacity, BM: `/${blend}` });
    const known = this.#states.get(settings);
    if (known !== undefined) return known;
    const name = `S${String(this.#states.size + 1)}`;
    this.#states.set(settings, name);
    return name;
  }

  /** Name of a change of colour from the top to the bottom of a square with sides of one. */
  shading(stops: readonly { readonly at: number; readonly color: Rgba }[]): string {
    const colorAt = (index: number): string => array((stops[index]?.color ?? []).slice(0, 3));
    const steps = range(stops.length - 1).map((index) =>
      dictionary({
        FunctionType: 2,
        Domain: '[0 1]',
        C0: colorAt(index),
        C1: colorAt(index + 1),
        N: 1,
      }),
    );
    const change = dictionary({
      FunctionType: 3,
      Domain: '[0 1]',
      Functions: array(steps),
      Bounds: array(stops.slice(1, -1).map(({ at }) => at)),
      Encode: array(steps.flatMap(() => [0, 1])),
    });
    const settings = dictionary({
      ShadingType: 2,
      ColorSpace: '/DeviceRGB',
      Coords: '[0 0 0 1]',
      Function: change,
      Extend: '[true true]',
    });
    const known = this.#shadings.get(settings);
    if (known !== undefined) return known;
    const name = `G${String(this.#shadings.size + 1)}`;
    this.#shadings.set(settings, name);
    return name;
  }

  async addPicture({ width, height, colors, alpha }: PdfPicture): Promise<string> {
    const size = { Type: '/XObject', Subtype: '/Image', Width: width, Height: height };
    const common = { ...size, BitsPerComponent: 8, Interpolate: 'true' };
    const mask =
      alpha === null
        ? null
        : await this.#file.addStream({ ...common, ColorSpace: '/DeviceGray' }, alpha);
    const picture = await this.#file.addStream(
      {
        ...common,
        ColorSpace: '/DeviceRGB',
        SMask: mask,
        ...(colors.type === 'jpeg' ? { Filter: '/DCTDecode' } : {}),
      },
      colors.bytes,
    );
    return this.#name(picture);
  }

  /** Something that shines through as a whole, although its parts lie on each other. */
  async addGroup(content: string): Promise<string> {
    const group = await this.#file.addStream(
      {
        Type: '/XObject',
        Subtype: '/Form',
        BBox: array(EVERYTHING),
        Group: '<< /S /Transparency >>',
        Resources: this.ref,
      },
      content,
    );
    return this.#name(group);
  }

  async finish(): Promise<void> {
    const byName = (list: ReadonlyMap<string, string>): string =>
      dictionary(Object.fromEntries([...list].map(([settings, name]) => [name, settings])));
    this.#file.set(
      this.ref,
      dictionary({
        Font: await this.lettering.addTo(this.#file),
        ExtGState: byName(this.#states),
        Shading: byName(this.#shadings),
        XObject: dictionary(this.#drawings),
      }),
    );
  }

  #name(ref: Ref): string {
    const name = `X${String(Object.keys(this.#drawings).length + 1)}`;
    this.#drawings[name] = ref;
    return name;
  }
}

/** One instruction of a page: numbers first, then its name. */
export function operator(name: string, ...values: readonly (number | string)[]): string {
  return [
    ...values.map((value) => (typeof value === 'number' ? decimal(value) : value)),
    name,
  ].join(' ');
}
