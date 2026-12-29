import { expect, test, type Page } from '@playwright/test';
import { openPlayground, quiet, state } from '../engine/playground.ts';
import { measure, turnWheel } from '../frames/acting.ts';

declare global {
  interface Window {
    /** Makes the graphics card refuse something. */
    failWebGpu: () => void;
  }
}

/** Lets the test break the device that the board has opened. */
async function watchDevice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const request = navigator.gpu.requestAdapter.bind(navigator.gpu);
    navigator.gpu.requestAdapter = async () => {
      const adapter = await request();
      if (adapter === null) return null;
      const requestDevice = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async (wanted) => {
        const device = await requestDevice(wanted);
        window.failWebGpu = () => {
          device.dispatchEvent(new Event('uncapturederror'));
        };
        return device;
      };
      return adapter;
    };
  });
}

const webGpuOf = async (page: Page) => (await state(page))?.webGpu;

async function prefer(page: Page, isWanted: boolean): Promise<void> {
  await page.evaluate((prefersWebGpu) => {
    window.playground.engine.update({ prefersWebGpu });
  }, isWanted);
}

/** Whether there is a canvas with a picture on it, and not one in a single colour. */
const colorsShown = async (page: Page): Promise<number> => {
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async (encoded) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${encoded}`)).blob(),
    );
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    if (context === null) throw new Error('There is no canvas.');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return new Set(new Uint32Array(data.buffer)).size;
  }, picture);
};

test('PER-10 AK3: with WebGPU switched on and off on an open board should keep showing it', async ({
  page,
}) => {
  await watchDevice(page);
  await openPlayground(page, 'count=30');
  const counts = [await colorsShown(page)];

  await prefer(page, true);
  await expect.poll(() => webGpuOf(page), { timeout: 12_000 }).toBe('on');
  await quiet(page);
  counts.push(await colorsShown(page));
  await prefer(page, false);
  await quiet(page);
  counts.push(await colorsShown(page));

  expect(await webGpuOf(page)).toBe('off');
  expect(Math.min(...counts)).toBeGreaterThan(50);
  await expect(page.locator('[aria-hidden=true] > canvas')).toHaveCount(2);
});

test('PER-10 AK4: with WebGPU failing on an open board should go on with WebGL', async ({
  page,
}) => {
  await watchDevice(page);
  await openPlayground(page, 'count=30');
  await prefer(page, true);
  await expect.poll(() => webGpuOf(page), { timeout: 12_000 }).toBe('on');
  await quiet(page);

  await page.evaluate(() => {
    window.failWebGpu();
  });
  await expect.poll(() => webGpuOf(page), { timeout: 2000 }).toBe('failed');
  await quiet(page);

  expect((await state(page))?.graphics).toBe('ok');
  expect(await colorsShown(page)).toBeGreaterThan(50);
});

test('PER-10: with WebGPU drawing should count its pictures as well', async ({ page }) => {
  await openPlayground(page, 'count=30');
  await prefer(page, true);
  await expect.poll(() => webGpuOf(page), { timeout: 12_000 }).toBe('on');
  await quiet(page);

  const { frames } = await measure(page, 'moving the view', () => turnWheel(page, 2, 1.5), 20);

  expect(await webGpuOf(page)).toBe('on');
  expect(frames).toBeGreaterThan(0);
});

/** Wider than WebGPU promises without being asked for more, as across several large screens. */
test.describe('PER-10 AK4: a very wide window', () => {
  test.use({ viewport: { width: 2100, height: 200 }, deviceScaleFactor: 4 });

  test('with a card that can draw it should stay with WebGPU', async ({ page }) => {
    await openPlayground(page, 'count=30');

    await prefer(page, true);
    await expect.poll(() => webGpuOf(page), { timeout: 12_000 }).toBe('on');
    await quiet(page);

    expect(await colorsShown(page)).toBeGreaterThan(50);
    expect(await webGpuOf(page)).toBe('on');
  });

  test('with a card that cannot draw it should go on with WebGL', async ({ page }) => {
    await page.addInitScript(() => {
      const { prototype } = GPUAdapter;
      const request = Reflect.get(prototype, 'requestDevice');
      prototype.requestDevice = function () {
        return request.call(this);
      };
    });
    await openPlayground(page, 'count=30');

    await prefer(page, true);
    await expect.poll(() => webGpuOf(page), { timeout: 12_000 }).toBe('failed');
    await quiet(page);

    expect((await state(page))?.graphics).toBe('ok');
    expect(await colorsShown(page)).toBeGreaterThan(50);
  });
});
