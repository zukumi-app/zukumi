export type PictureType = 'avif' | 'gif' | 'heic' | 'jpeg' | 'png' | 'svg' | 'webp';

/** As many bytes as it takes to tell the types apart. */
export const headBytes = 4_096;

/** Offered when choosing files. What a file really is, only its beginning tells. */
export const acceptedFiles =
  'image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml,image/heic,image/heif';

const signatures: readonly { readonly type: PictureType; readonly bytes: readonly number[] }[] = [
  { type: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
];
const heicBrands = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

/** Tells the type from the beginning of the file, because names and declared types can be wrong. */
export function pictureTypeOf(head: Uint8Array): PictureType | null {
  const signature = signatures.find(({ bytes }) => bytes.every((byte, at) => head[at] === byte));
  if (signature !== undefined) return signature.type;
  if (latin(head, 0, 4) === 'RIFF' && latin(head, 8, 12) === 'WEBP') return 'webp';
  if (latin(head, 4, 8) === 'ftyp') return containerType(head);
  return isVector(new TextDecoder().decode(head)) ? 'svg' : null;
}

/** AVIF and HEIC share a container. The list of brands at its beginning tells them apart. */
function containerType(head: Uint8Array): PictureType | null {
  const length = new DataView(head.buffer, head.byteOffset).getUint32(0);
  const brands = latin(head, 8, Math.min(length, head.length)).match(/.{4}/gs) ?? [];
  if (brands.some((brand) => brand === 'avif' || brand === 'avis')) return 'avif';
  return brands.some((brand) => heicBrands.includes(brand)) ? 'heic' : null;
}

function isVector(text: string): boolean {
  return /^\uFEFF?\s*<(\?xml|!--|!doctype svg|svg)/i.test(text) && /<svg[\s>]/i.test(text);
}

function latin(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}
