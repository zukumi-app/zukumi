import type { BrowserContext } from '@playwright/test';

/** The code for kanban boards, mind maps and other kinds that most boards do without. */
const views = /person_figure:[\w$]+,stack:[\w$]+,table:[\w$]+\}/;

/** It arrives only once the test lets it. */
export async function holdEnginePartsBack(
  context: BrowserContext,
): Promise<{ readonly isAskedFor: Promise<undefined>; readonly release: () => void }> {
  const released = Promise.withResolvers<undefined>();
  const asked = Promise.withResolvers<undefined>();
  await context.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (views.test(body)) {
      asked.resolve(undefined);
      await released.promise;
    }
    await route.fulfill({ response, body });
  });
  return {
    isAskedFor: asked.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
}
