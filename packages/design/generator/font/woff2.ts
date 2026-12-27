import { brotliDecompressSync } from 'node:zlib';
import { ByteReader } from './byte-reader.ts';

/** The tables of a font by name. `isTransformed` ones are stored in the way of the container. */
export type FontTables = ReadonlyMap<string, FontTable>;

export interface FontTable {
  readonly bytes: Uint8Array;
  readonly isTransformed: boolean;
}

const SIGNATURE = 'wOF2';
const HEADER_LENGTH = 48;
const OTHER_TAG = 63;
/** Tables that the container knows by number. */
const knownTags = [
  ...['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf'],
  ...['loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT'],
  ...['VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT'],
  ...['CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar'],
  ...['fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd'],
  ...['prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'],
];

/** Unpacks a font file in the format WOFF2. */
export function readTables(file: Uint8Array): FontTables {
  const reader = new ByteReader(file);
  if (reader.tag() !== SIGNATURE) throw new Error('This is no font in the format WOFF2.');
  reader.position = 12;
  const count = reader.uint16();
  reader.position = 20;
  const compressedLength = reader.uint32();
  reader.position = HEADER_LENGTH;
  const entries = reader.list(count, () => readEntry(reader));
  const content = new ByteReader(brotliDecompressSync(reader.bytes(compressedLength)));
  return new Map(
    entries.map(({ tag, length, isTransformed }) => [
      tag,
      { bytes: content.bytes(length), isTransformed },
    ]),
  );
}

function readEntry(reader: ByteReader): { tag: string; length: number; isTransformed: boolean } {
  const flags = reader.uint8();
  const index = flags & 0x3f;
  const tag = index === OTHER_TAG ? reader.tag() : (knownTags[index] ?? '');
  const version = flags >> 6;
  // For outlines the number three means unchanged, for everything else zero does.
  const isTransformed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0;
  const length = readLength(reader);
  return { tag, length: isTransformed ? readLength(reader) : length, isTransformed };
}

/** Seven bits for each byte. The highest bit says that another byte follows. */
function readLength(reader: ByteReader): number {
  let length = 0;
  for (;;) {
    const byte = reader.uint8();
    length = length * 0x80 + (byte & 0x7f);
    if (byte < 0x80) return length;
  }
}
