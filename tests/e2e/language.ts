import { expect, type Locator, type Page } from '@playwright/test';

/** Ends every text of the artificial language, so what lacks it does not come from a table. */
const mark = '~';

declare global {
  /** What the framework puts into a page. */
  var useNuxtApp: () => {
    readonly $areas: { readonly prepare: (language: string) => Promise<void> };
    readonly $i18n: { readonly setLocale: (language: string) => Promise<void> };
  };
}

/** Switches the open page to a language. Nobody can choose the artificial one, "qps". */
export async function speak(page: Page, language: 'de' | 'qps'): Promise<void> {
  await page.evaluate(async (code) => {
    const { $areas, $i18n } = globalThis.useNuxtApp();
    await $areas.prepare(code);
    await $i18n.setLocale(code);
  }, language);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
}

/** Translated texts that are cut off, or that leave the button they stand on. */
export async function cutOff(area: Locator): Promise<string[]> {
  return area.evaluate((root, wanted) => {
    const beyond = (text: DOMRect, box: DOMRect) => ({
      isWider: text.left < box.left - 1 || text.right > box.right + 1,
      isHigher: text.top < box.top - 1 || text.bottom > box.bottom + 1,
    });
    const fateIn = (text: DOMRect, frame: Element): 'cut' | 'fine' | 'undecided' => {
      const { overflowX, overflowY, clipPath } = getComputedStyle(frame);
      const box = frame.getBoundingClientRect();
      // Only for screen readers.
      if (clipPath !== 'none' || box.width <= 1) return 'fine';
      const isButton = frame.matches('button, a');
      const hides = (overflow: string): boolean =>
        isButton || overflow === 'hidden' || overflow === 'clip';
      const { isWider, isHigher } = beyond(text, box);
      if ((hides(overflowX) && isWider) || (hides(overflowY) && isHigher)) return 'cut';
      // What can be scrolled can be read.
      return overflowX === 'auto' || overflowY === 'auto' ? 'fine' : 'undecided';
    };
    const isCut = (text: DOMRect, parent: Element): boolean => {
      for (let frame: Element | null = parent; frame !== null; frame = frame.parentElement) {
        const fate = fateIn(text, frame);
        if (fate !== 'undecided') return fate === 'cut';
      }
      return false;
    };
    const found: string[] = [];
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() !== null) {
      const { currentNode: node } = texts;
      const parent = node.parentElement;
      if (parent === null || node.textContent?.includes(wanted) !== true) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      if (isCut(text, parent)) found.push(node.textContent.trim());
    }
    return found;
  }, mark);
}

/** Visible texts that do not come from a table, without those that belong to the content. */
export async function untranslated(area: Locator, content: RegExp): Promise<string[]> {
  const texts = await area.evaluate((root) => {
    const found: string[] = [];
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode() !== null) {
      const { currentNode: node } = nodes;
      const isShown = node.parentElement?.checkVisibility({ visibilityProperty: true });
      const text = node.textContent?.trim() ?? '';
      if (isShown === true && /\p{L}/u.test(text)) found.push(text);
    }
    const names = [...root.querySelectorAll('[aria-label]')].map(
      (element) => element.getAttribute('aria-label') ?? '',
    );
    return [...found, ...names];
  });
  return texts.filter((text) => !text.includes(mark) && !content.test(text));
}
