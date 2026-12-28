import type { Page } from '@playwright/test';
import { openPlayground, quiet } from './playground.ts';

/** Takes the graphics card away, as the system does when it is short of memory. */
export function loseGraphics(page: Page): Promise<void> {
  return page.evaluate(() => {
    const canvas = [...document.querySelectorAll('canvas')].find(
      (element) => element.getContext('webgl2') !== null,
    );
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
}

/** Shows one note with more text than fits. */
export async function openLongNote(page: Page): Promise<void> {
  await openPlayground(page, 'count=1&bare');
  await page.evaluate(() => {
    const { document, engine, ids } = window.playground;
    const [id = ''] = ids();
    const text = 'Werkzeuge gereinigt zurückbringen und in die Liste eintragen. '.repeat(12);
    document().write(id, 'text', {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    engine.invalidate(new Set([id]));
    engine.camera.jumpTo({ center: { x: 300, y: 300 }, zoom: 1 });
  });
  await quiet(page);
}

export const belowLongNote = { x: 380, y: 330, width: 60, height: 40 };
