import type { Page } from '@playwright/test';

/** What could glide to a new state or repeat a movement, by its tag and classes. */
export async function moving(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seconds = (list: string): number => Math.max(...list.split(',').map(Number.parseFloat));
    return [...document.querySelectorAll('*')].flatMap((element) =>
      [undefined, '::before', '::after'].flatMap((part) => {
        const style = getComputedStyle(element, part);
        const glides = seconds(style.transitionDuration) > 0;
        // Something that only appears later is there at once and stays.
        const isMoment =
          seconds(style.animationDuration) <= 0.001 && style.animationIterationCount === '1';
        const plays = style.animationName !== 'none' && !isMoment;
        return glides || plays ? [`${element.tagName} ${element.className}${part ?? ''}`] : [];
      }),
    );
  });
}
