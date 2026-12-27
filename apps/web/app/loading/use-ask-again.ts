import { showNotice } from '../notice/notices';
import type { TextKey } from '../composables/useText';
import type { AskAgain } from './retry';

/** Everybody who waits for the same answer. */
const waiting: (() => void)[] = [];

/** Says that a part of the page is missing, with a way to try again. */
export function useAskAgain(
  missing: TextKey = 'common.missing',
  stillMissing: TextKey = 'common.stillMissing',
): AskAgain {
  const text = useText();
  return (hasFailedBefore) =>
    new Promise((resolve) => {
      waiting.push(resolve);
      showNotice({
        text: text(hasFailedBefore ? stillMissing : missing),
        stays: true,
        action: hasFailedBefore
          ? {
              // Some browsers do not ask for a file again that was missing once.
              label: text('common.reload'),
              run: () => {
                globalThis.location.reload();
              },
            }
          : {
              label: text('common.retry'),
              run: () => {
                for (const goOn of waiting.splice(0)) goOn();
              },
            },
      });
    });
}
