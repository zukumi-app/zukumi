/** Reads what the own writer has written, following the table of places as other programs do. */
export class PdfReader {
  readonly #text: string;
  readonly #bytes: Uint8Array<ArrayBuffer>;
  readonly #places: readonly number[];

  private constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.#bytes = bytes;
    // One character for each byte, so that places in both are the same.
    this.#text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
    const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(this.#text)?.[1]);
    const lines = this.#text.slice(table).split('\n');
    if (lines[0] !== 'xref') throw new Error('The table is not where the file says.');
    this.#places = lines
      .slice(2)
      .filter((line) => / [nf] $/.test(line))
      .map((line) => Number(line.slice(0, 10)));
  }

  static async open(blob: Blob): Promise<PdfReader> {
    return new PdfReader(new Uint8Array(await blob.arrayBuffer()));
  }

  get trailer(): string {
    return /trailer\n(.*)\n/.exec(this.#text)?.[1] ?? '';
  }

  /** The entries of an object as written in the file. */
  object(ref: string): string {
    const start = this.#startOf(ref);
    const ends = ['\nstream\n', '\nendobj'].map((end) => this.#text.indexOf(end, start));
    return this.#text.slice(start, Math.min(...ends.filter((end) => end !== -1)));
  }

  /** All objects that have this type, in the order of the file. */
  ofType(type: string): string[] {
    return this.#places
      .slice(1)
      .map((...[, index]) => this.object(`${String(index + 1)} 0 R`))
      .filter((object) => new RegExp(`/Type /${type}\\b`).test(object));
  }

  async stream(ref: string): Promise<string> {
    const entries = this.object(ref);
    const start = this.#startOf(ref) + entries.length + '\nstream\n'.length;
    const length = Number(/\/Length (\d+)/.exec(entries)?.[1]);
    const data = new Blob([this.#bytes.slice(start, start + length)]);
    return new Response(data.stream().pipeThrough(new DecompressionStream('deflate'))).text();
  }

  /** What a person would copy from a page. */
  async textOf(page: string): Promise<string> {
    const fonts = await this.#meanings(entry(this.object(entry(page, 'Resources')), 'Font'));
    let font: ReadonlyMap<string, string> = new Map();
    let text = '';
    for (const line of (await this.stream(entry(page, 'Contents'))).split('\n')) {
      const chosen = /^\/(F\d+) 1 Tf$/.exec(line)?.[1];
      if (chosen !== undefined) font = fonts.get(chosen) ?? new Map<string, string>();
      if (/ T[jJ]$/.test(line)) text += meaningOf(line, font);
      if (line === 'ET') text += '\n';
    }
    return text;
  }

  async #meanings(fonts: string): Promise<Map<string, Map<string, string>>> {
    const list = [...fonts.matchAll(/\/(F\d+) (\d+ 0 R)/g)];
    return new Map(
      await Promise.all(
        list.map(async ([, name = '', ref = '']) => {
          const table = await this.stream(entry(this.object(ref), 'ToUnicode'));
          const pairs = [...table.matchAll(/^<(\w\w)> <(\w+)>$/gm)].filter(
            ([, , meaning = '']) => meaning.length >= 4,
          );
          return [
            name,
            new Map(pairs.map(([, code = '', text = '']) => [code, decoded(text)])),
          ] as const;
        }),
      ),
    );
  }

  #startOf(ref: string): number {
    const number = Number.parseInt(ref, 10);
    const place = this.#places[number] ?? -1;
    const head = `${String(number)} 0 obj\n`;
    if (!this.#text.startsWith(head, place)) throw new Error(`There is no object ${ref}.`);
    return place + head.length;
  }
}

function meaningOf(line: string, font: ReadonlyMap<string, string>): string {
  return [...line.matchAll(/<(\w\w)>/g)].map(([, code]) => font.get(code ?? '')).join('');
}

/** Value of an entry: a pointer, a name, a text, a number, or a list or dictionary as a whole. */
export function entry(object: string, name: string): string {
  const start = object.search(new RegExp(`/${name}[ /<\\[(]`));
  if (start === -1) throw new Error(`There is no entry "${name}".`);
  const rest = object.slice(start + name.length + 1).trimStart();
  const simple = /^(\d+ 0 R|\/[\w-]+|<[\dA-F]*>|\([^)]*\)|-?[\d.]+)/i.exec(rest)?.[0];
  if (simple !== undefined && !rest.startsWith('<<')) return simple;
  const end = endOfWhole(rest);
  if (end === null) throw new Error(`The entry "${name}" does not end.`);
  return rest.slice(0, end);
}

/** Behind the bracket that closes the first one, null without it. */
function endOfWhole(text: string): number | null {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (/[[<]/.test(character)) depth += 1;
    if (/[\]>]/.test(character)) depth -= 1;
    if (depth === 0) return index + 1;
  }
  return null;
}

/** Text of a string in hexadecimal digits, with or without the mark at its beginning. */
export function decoded(digits: string): string {
  const units = digits.replace(/[<>]/g, '').match(/.{4}/g) ?? [];
  return String.fromCharCode(...units.map((unit) => Number.parseInt(unit, 16))).replace(
    '\uFEFF',
    '',
  );
}
