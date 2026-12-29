import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';

const waiting = new Map<Element, () => void>();
let observer: IntersectionObserver | undefined;

/** Lists can hold hundreds of elements that wait, so one observer looks after all of them. */
function waitFor(element: Element, come: () => void): void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) if (isIntersecting) waiting.get(target)?.();
    },
    { rootMargin: '300px' },
  );
  waiting.set(element, come);
  observer.observe(element);
}

function forget(element: Element): void {
  waiting.delete(element);
  observer?.unobserve(element);
}

/** Turns true once the element comes near the visible part of the page, and stays so. */
export function useComingIntoView(element: Readonly<Ref<Element | null>>): Readonly<Ref<boolean>> {
  const hasCome = shallowRef(false);
  let watched: Element | null = null;
  function stop(): void {
    if (watched !== null) forget(watched);
    watched = null;
  }
  watch(
    element,
    (now) => {
      stop();
      if (now === null || hasCome.value) return;
      watched = now;
      waitFor(now, () => {
        hasCome.value = true;
        stop();
      });
    },
    { immediate: true, flush: 'post' },
  );
  onScopeDispose(stop);
  return hasCome;
}
