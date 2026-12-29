import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type OpenedDevice, openGpuSurface, type Opening } from './open.ts';
import { createTestDevice, type TestDevice } from './test-support.ts';

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

const limits = { maxTextureDimension2D: 16_384 };
const target = { resize: () => undefined, view: () => ({ label: '' }), release: () => undefined };

/** Opens a surface with a device that can be watched. */
function open(
  change: Partial<Opening<OpenedDevice>> = {},
  { device }: TestDevice = createTestDevice(),
  isSoftware = false,
) {
  return openGpuSurface({
    entry: {
      getPreferredCanvasFormat: () => 'bgra8unorm',
      requestAdapter: () =>
        Promise.resolve({
          info: { isFallbackAdapter: isSoftware },
          limits,
          requestDevice: () => Promise.resolve(device),
        }),
    },
    createTarget: () => target,
    pages: 3,
    ...change,
  });
}

const entryWith = (
  requestAdapter: Opening<OpenedDevice>['entry']['requestAdapter'],
): Partial<Opening<OpenedDevice>> => ({
  entry: { getPreferredCanvasFormat: () => 'bgra8unorm', requestAdapter },
});

/** Whether a promise has settled by now. */
async function hasSettled(promise: Promise<unknown>): Promise<boolean> {
  const settled = vi.fn<() => void>();
  void promise.then(settled);
  await vi.advanceTimersByTimeAsync(0);
  return settled.mock.calls.length > 0;
}

describe('PER-10 AK4: start', () => {
  it('with a graphics card that draws should offer a surface', async () => {
    expect(await open()).not.toBeNull();
  });

  it('with a card for larger pictures than usual should ask for them', async () => {
    const { device } = createTestDevice();
    const requestDevice = vi.fn(() => Promise.resolve(device));

    await open(
      entryWith(() =>
        Promise.resolve({ info: { isFallbackAdapter: false }, limits, requestDevice }),
      ),
    );

    expect(requestDevice).toHaveBeenCalledWith({ requiredLimits: limits });
  });

  it.each([
    ['no graphics card', () => Promise.resolve(null)],
    ['a browser that refuses', () => Promise.reject(new Error('refused'))],
  ])('with %s should offer none', async (_, requestAdapter) => {
    expect(await open(entryWith(requestAdapter))).toBeNull();
  });

  it('with a processor in place of the card should offer none, unless that is wanted', async () => {
    const refused = await open({}, createTestDevice(), true);
    const wanted = await open({ allowsSoftware: true }, createTestDevice(), true);

    expect([refused === null, wanted === null]).toEqual([true, false]);
  });

  it('with no answer within ten seconds should offer none, and free what comes later', async () => {
    const test = createTestDevice();
    const late = Promise.withResolvers<null>();
    const opening = open(
      entryWith(async () => {
        await late.promise;
        return {
          info: { isFallbackAdapter: false },
          limits,
          requestDevice: () => Promise.resolve(test.device),
        };
      }),
    );
    await vi.advanceTimersByTimeAsync(10_000);

    const opened = await opening;
    late.resolve(null);
    await vi.advanceTimersByTimeAsync(0);

    expect(opened).toBeNull();
    expect((await test.device.lost).reason).toBe('destroyed');
  });
});

describe('PER-10 AK4: a device that cannot draw', () => {
  it('with a canvas that shows nothing should give the device back', async () => {
    const test = createTestDevice();

    const opened = await open({ createTarget: () => null }, test);

    expect(opened).toBeNull();
    expect((await test.device.lost).reason).toBe('destroyed');
  });

  it('with a first picture that fails should offer none and free everything', async () => {
    const test = createTestDevice({ message: 'invalid' });

    expect(await open({}, test)).toBeNull();
    expect(test.alive()).toEqual([]);
  });

  it('with an error that only the device tells about should offer none', async () => {
    const test = createTestDevice();
    const createTarget = () => {
      test.fail();
      return target;
    };

    expect(await open({ createTarget }, test)).toBeNull();
  });
});

describe('PER-10 AK4: loss', () => {
  it.each([
    [
      'the device gone',
      true,
      ({ lose }: TestDevice) => {
        lose('unknown');
      },
    ],
    [
      'something refused later',
      true,
      ({ fail }: TestDevice) => {
        fail();
      },
    ],
    [
      'the board left',
      false,
      ({ device }: TestDevice) => {
        device.destroy();
      },
    ],
  ])('with %s should tell so: %s', async (_, isLost, act) => {
    const test = createTestDevice();
    const opened = await open({}, test);
    if (opened === null) throw new Error('There is no surface.');

    act(test);

    expect(await hasSettled(opened.lost)).toBe(isLost);
  });
});
