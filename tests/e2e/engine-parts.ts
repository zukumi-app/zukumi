import type { BrowserContext } from '@playwright/test';

/**
 * The code for kanban boards, mind maps and other kinds that most boards do without. Builds keep the
 * names under which it is offered, while they shorten and rearrange what stands behind them.
 */
const views = /\blaterViews:\(\)=>/;

/** The code that draws a board for a file, its preview included. */
export const exportPart = /\busefulScales:\(\)=>/;

interface HeldPart {
  readonly isAskedFor: Promise<undefined>;
  readonly release: () => Promise<void>;
  /** What arrives in its place does not work. */
  readonly spoil: () => Promise<void>;
}

/** It arrives only once the test lets it. Letting it waits until something has been held back. */
export async function holdEnginePartsBack(
  context: BrowserContext,
  part = views,
): Promise<HeldPart> {
  const released = Promise.withResolvers<'whole' | 'spoiled'>();
  const asked = Promise.withResolvers<undefined>();
  await context.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const isHeld = part.test(body);
    if (isHeld) asked.resolve(undefined);
    const isSpoiled = isHeld && (await released.promise) === 'spoiled';
    await route.fulfill({ response, body: isSpoiled ? "throw new Error('Spoiled')" : body });
  });
  const letCome = async (state: 'whole' | 'spoiled'): Promise<void> => {
    await asked.promise;
    released.resolve(state);
  };
  return {
    isAskedFor: asked.promise,
    release: () => letCome('whole'),
    spoil: () => letCome('spoiled'),
  };
}
