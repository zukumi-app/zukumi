import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { browserCodec } from './browser-codec';

// What a real browser makes of a picture is tested in browsers. Here it is only what they are asked for.
class FakeBitmap {
  readonly close = vi.fn();
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
}

/** Knows the attributes of the outermost element, which is all that is read and changed. */
class FakeElement {
  readonly attributes: Map<string, string>;
  constructor(text: string) {
    this.attributes = new Map(
      [...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name = '', value = '']) => [name, value]),
    );
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

const decodeImage = vi.fn(() => Promise.resolve());
const revokeObjectURL = vi.fn();
let given: Blob | null = null;

beforeEach(() => {
  given = null;
  decodeImage.mockReset().mockResolvedValue(undefined);
  revokeObjectURL.mockReset();
  vi.stubGlobal('ImageBitmap', FakeBitmap);
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      readonly naturalWidth = 40;
      readonly naturalHeight = 20;
      readonly decode = decodeImage;
    },
  );
  vi.stubGlobal('URL', {
    createObjectURL: (blob: Blob) => {
      given = blob;
      return 'blob:picture';
    },
    revokeObjectURL,
  });
  vi.stubGlobal(
    'DOMParser',
    class {
      parseFromString = (text: string) => ({ documentElement: new FakeElement(text) });
    },
  );
  vi.stubGlobal(
    'XMLSerializer',
    class {
      serializeToString = ({ documentElement }: { documentElement: FakeElement }) =>
        JSON.stringify(Object.fromEntries(documentElement.attributes));
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The size the browser is given to draw the vector picture in. */
async function sizeGivenFor(attributes: string): Promise<unknown[]> {
  await browserCodec.decodeVector(new Blob([`<svg ${attributes}/>`]));
  const { width, height } = JSON.parse((await given?.text()) ?? '{}') as Record<string, unknown>;
  return [width, height];
}

it.each([
  ['no size', 'viewBox="0 0 40 20"', ['40', '20']],
  ['a view box written with commas', 'viewBox=" 0,0, 40,20 "', ['40', '20']],
  ['a size relative to the page', 'width="100%" height="100%" viewBox="0 0 40 20"', ['40', '20']],
  ['only one side', 'width="10" viewBox="0 0 40 20"', ['40', '20']],
  ['a size of its own', 'width="10" height="5px" viewBox="0 0 40 20"', ['10', '5px']],
  ['neither a size nor a view box', 'id="a"', [undefined, undefined]],
  ['a view box without an extent', 'viewBox="0 0 0 20"', [undefined, undefined]],
])(
  'OBJ-07 AK5: with a vector picture with %s should draw it in the right size',
  async (_, attributes, size) => {
    expect(await sizeGivenFor(attributes)).toEqual(size);
  },
);

it('OBJ-07 AK5: with a vector picture that cannot be read should say so and free its memory', async () => {
  decodeImage.mockRejectedValue(new Error('Broken'));

  const decoding = browserCodec.decodeVector(new Blob(['<svg/>']));

  await expect(decoding).rejects.toThrow('Broken');
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:picture');
});

it('OBJ-07 AK1: with a photo taken sideways should turn it as the camera says', async () => {
  const createImageBitmap = vi.fn(() => Promise.resolve(new FakeBitmap(30, 60)));
  vi.stubGlobal('createImageBitmap', createImageBitmap);
  const file = new Blob(['photo']);

  const { width, height } = await browserCodec.decode(file);

  expect(createImageBitmap).toHaveBeenCalledExactlyOnceWith(file, {
    imageOrientation: 'from-image',
  });
  expect([width, height]).toEqual([30, 60]);
});

it('OBJ-07 AK1: with a browser that offers no canvas should fail instead of losing the picture', async () => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => null;
    },
  );
  const picture = {
    source: new FakeBitmap(300, 150) as unknown as ImageBitmap,
    width: 300,
    height: 150,
  };

  const encoding = browserCodec.encode(picture, { width: 100, height: 50 }, 'image/jpeg');

  await expect(encoding).rejects.toThrow('The browser offers no canvas');
});

it('OBJ-07 AK1: with a picture that is no longer needed should free its memory', () => {
  const source = new FakeBitmap(300, 150);

  browserCodec.release({ source: source as unknown as ImageBitmap, width: 300, height: 150 });

  expect(source.close).toHaveBeenCalledOnce();
});

it('OBJ-07 AK5: with a vector picture that is no longer needed should have nothing to free', async () => {
  const picture = await browserCodec.decodeVector(new Blob(['<svg/>']));

  expect(() => {
    browserCodec.release(picture);
  }).not.toThrow();
});
