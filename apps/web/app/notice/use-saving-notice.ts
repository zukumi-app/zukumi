import { onBeforeUnmount } from 'vue';
import type { Choices } from '../api/use-choices';
import { sayWhile } from './in-background';

/** What still waits when its dialog closes is saved all the same. Says so for as long as it takes. */
export function useSavingNotice(
  { isWaiting, settled }: Pick<Choices<unknown>, 'isWaiting' | 'settled'>,
  text: string,
): void {
  onBeforeUnmount(() => {
    if (isWaiting()) void sayWhile(text, settled);
  });
}
