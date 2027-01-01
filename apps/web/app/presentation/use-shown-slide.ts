import type { Id } from '@zukumi/model';
import { readonly, shallowRef, watch, type Ref } from 'vue';

/**
 * The slide the board shows. Another one waits until the person has finished writing or dragging, so
 * that nothing goes away under their hands. The first one and the end do not wait.
 */
export function useShownSlide(
  wanted: () => Id | null,
  isBusy: () => boolean,
): Readonly<Ref<Id | null>> {
  const shown = shallowRef<Id | null>(wanted());
  watch(
    [wanted, isBusy],
    ([slide, isWaiting]) => {
      if (slide === null || shown.value === null || !isWaiting) shown.value = slide;
    },
    { flush: 'sync' },
  );
  return readonly(shown);
}
