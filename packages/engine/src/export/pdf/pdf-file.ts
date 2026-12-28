import { range } from '../../range.ts';

/** Points from one object of a file to another. */
export type Ref = `${string} 0 R`;

type Entries = Readonly<Record<string, string | number | null>>;

const encoder = new TextEncoder();
/** The second line tells programs that the file is not only text. */
const HEADER = '%PDF-1.7\n%\u00E2\u00E3\u00CF\u00D3\n';

/** Puts numbered objects together to a PDF file. */
export class PdfFile {
  readonly #objects: (readonly Uint8Array<ArrayBuffer>[] | null)[] = [];

  /** For objects that point to each other. */
  reserve(): Ref {
    const number = this.#objects.push(null);
    return `${String(number)} 0 R`;
  }

  set(ref: Ref, body: string): void {
    this.#objects[Number.parseInt(ref, 10) - 1] = [encoder.encode(body)];
  }

  add(body: string): Ref {
    const ref = this.reserve();
    this.set(ref, body);
    return ref;
  }

  /** Compressed, unless the entries name another filter. */
  async addStream(entries: Entries, content: string | Uint8Array<ArrayBuffer>): Promise<Ref> {
    const ref = this.reserve();
    const raw = typeof content === 'string' ? encoder.encode(content) : content;
    const isPacked = 'Filter' in entries;
    const data = isPacked ? raw : await deflated(raw);
    const head = dictionary({
      ...(isPacked ? {} : { Filter: '/FlateDecode' }),
      ...entries,
      Length: data.length,
    });
    this.#objects[Number.parseInt(ref, 10) - 1] = [
      encoder.encode(`${head}\nstream\n`),
      data,
      encoder.encode('\nendstream'),
    ];
    return ref;
  }

  finish(root: Ref, info: Ref): Uint8Array<ArrayBuffer>[] {
    const parts: Uint8Array<ArrayBuffer>[] = [Uint8Array.from(HEADER, codeOf)];
    let length = HEADER.length;
    const append = (part: Uint8Array<ArrayBuffer>): void => {
      parts.push(part);
      length += part.length;
    };
    const starts = this.#objects.map((object, index) => {
      if (object === null) throw new Error('An object of the document has no content.');
      const start = length;
      append(encoder.encode(`${String(index + 1)} 0 obj\n`));
      object.forEach(append);
      append(encoder.encode('\nendobj\n'));
      return start;
    });
    const count = starts.length + 1;
    const table = [
      `xref\n0 ${String(count)}`,
      '0000000000 65535 f ',
      ...starts.map((start) => `${String(start).padStart(10, '0')} 00000 n `),
      `trailer\n${dictionary({ Size: count, Root: root, Info: info })}`,
      `startxref\n${String(length)}\n%%EOF\n`,
    ];
    append(encoder.encode(table.join('\n')));
    return parts;
  }
}

/** Entries without a value are left out. */
export function dictionary(entries: Entries): string {
  const list = Object.entries(entries).flatMap(([key, value]) =>
    value === null ? [] : `/${key} ${typeof value === 'number' ? decimal(value) : value}`,
  );
  return `<< ${list.join(' ')} >>`;
}

export function array(values: readonly (string | number)[]): string {
  return `[${values.map((value) => (typeof value === 'number' ? decimal(value) : value)).join(' ')}]`;
}

/** Text for people, in every language. */
export function textString(text: string): string {
  return `<FEFF${utf16(text)}>`;
}

/** Hexadecimal digits of the characters. */
export function utf16(text: string): string {
  return range(text.length)
    .map((index) => text.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0'))
    .join('');
}

/** Never with an exponent, which the format does not know. */
export function decimal(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError('A document needs finite numbers.');
  // Adding zero turns a negative zero into a plain one.
  const rounded = Math.round(value * 10_000) / 10_000 + 0;
  return Math.abs(rounded) < 1e-3 && rounded !== 0 ? rounded.toFixed(4) : String(rounded);
}

function codeOf(character: string): number {
  return character.charCodeAt(0);
}

async function deflated(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
