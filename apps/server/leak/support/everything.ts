import { channels, type Channel } from '../channels.ts';
import type { Observer } from './observer.ts';
import type { Scene } from './scene.ts';

const bundledMs = 200;
const everyChannel = Object.entries({ ...channels.routes, ...channels.messages });

function isAtTheEnd(channel: Channel): channel is Extract<Channel, { atTheEnd: unknown }> {
  return 'atTheEnd' in channel;
}

/** Everybody uses every way the server offers, on one instance after the other. */
export async function readEverything(
  scene: Scene,
  observers: readonly Observer[] = scene.observers,
): Promise<void> {
  scene.changeInstances();
  for (const [, exercise] of everyChannel) {
    if (typeof exercise !== 'function') continue;
    await Promise.all(
      observers.map(async (observer) => {
        await exercise(observer, scene);
        observer.closeOthers();
      }),
    );
  }
  // Whatever nobody has asked for comes in bundles.
  await new Promise((resolve) => {
    setTimeout(resolve, bundledMs);
  });
}

/** Signing out comes last, because nobody could ask for anything afterwards. */
export async function endEverything(
  scene: Scene,
  observers: readonly Observer[] = scene.observers,
): Promise<void> {
  const endings = everyChannel.filter(([, channel]) => isAtTheEnd(channel));
  const signingOut = ([name]: [string, Channel]): number => Number(name.includes('/auth/'));
  for (const [, ending] of endings.toSorted((a, b) => signingOut(a) - signingOut(b))) {
    if (!isAtTheEnd(ending)) continue;
    await Promise.all(observers.map((observer) => ending.atTheEnd(observer, scene)));
  }
}
