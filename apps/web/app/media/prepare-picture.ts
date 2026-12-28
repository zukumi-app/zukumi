import { limits } from '@zukumi/model';
import type { PictureType } from './picture-type';
import { headBytes, pictureTypeOf } from './picture-signature';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface PreparedPicture {
  readonly blob: Blob;
  /** In pixels. */
  readonly size: Size;
  /** What the picture itself asks for, in CSS pixels. */
  readonly shown: Size;
}

/** `unsupported`: this browser cannot read the format. `unreadable`: the file is damaged. */
export type PictureProblem = 'too_large' | 'unreadable' | 'unsupported';

export class PictureError extends Error {
  override readonly name = 'PictureError';
  readonly code: PictureProblem;

  constructor(code: PictureProblem) {
    super(code);
    this.code = code;
  }
}

/** The part only a browser can do. */
export interface PictureCodec<Decoded extends Size> {
  decode: (file: Blob) => Promise<Decoded>;
  /** Vector pictures come in the size they ask for. */
  decodeVector: (file: Blob) => Promise<Decoded>;
  /** May answer with PNG if the browser cannot write the type. */
  encode: (picture: Decoded, size: Size, type: string) => Promise<Blob>;
  release: (picture: Decoded) => void;
}

/** Longest side of a vector picture as pixels, sharp enough to enlarge it on the board. */
const vectorEdge = 2_048;

/** Makes a picture small enough for the board and leaves out everything but its pixels. */
export async function preparePicture<Decoded extends Size>(
  file: Blob,
  codec: PictureCodec<Decoded>,
): Promise<PreparedPicture> {
  const type = pictureTypeOf(new Uint8Array(await file.slice(0, headBytes).arrayBuffer()));
  if (type === null) throw new PictureError('unsupported');
  const isVector = type === 'svg';
  const picture = await (isVector ? codec.decodeVector(file) : codec.decode(file)).catch(() => {
    throw new PictureError(type === 'heic' ? 'unsupported' : 'unreadable');
  });
  try {
    if (!isVector && picture.width * picture.height > limits.imagePixels) {
      throw new PictureError('too_large');
    }
    return await encodedSmallEnough(picture, type, codec);
  } finally {
    codec.release(picture);
  }
}

/** The first size and format that the server accepts. */
async function encodedSmallEnough<Decoded extends Size>(
  picture: Decoded,
  type: PictureType,
  codec: PictureCodec<Decoded>,
): Promise<PreparedPicture> {
  const formats = formatsFor(type);
  for (const size of sizesFor(picture, type)) {
    for (const format of formats) {
      const blob = await codec.encode(picture, size, format).catch(() => {
        throw new PictureError('unreadable');
      });
      if (blob.size <= limits.imageBytes) {
        return { blob, size, shown: { width: picture.width, height: picture.height } };
      }
    }
  }
  throw new PictureError('too_large');
}

function sizesFor(picture: Size, type: PictureType): readonly Size[] {
  if (type === 'svg') return [scaledTo(picture, vectorEdge)];
  return [limits.imageEdge, limits.imageEdge / 2].map((edge) => fittedInto(picture, edge));
}

/** The first format keeps edges and transparency, the second is far smaller. */
function formatsFor(type: PictureType): readonly string[] {
  const isPhoto = type === 'jpeg' || type === 'heic';
  return isPhoto ? ['image/jpeg'] : ['image/png', 'image/webp'];
}

/** The same proportions with the longest side as given. */
function scaledTo({ width, height }: Size, edge: number): Size {
  const factor = edge / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * factor)),
    height: Math.max(1, Math.round(height * factor)),
  };
}

/** Never larger than before. A size of its own, because the decoded picture cannot be stored. */
function fittedInto({ width, height }: Size, edge: number): Size {
  const size = { width, height };
  return Math.max(width, height) <= edge ? size : scaledTo(size, edge);
}
