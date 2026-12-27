import { onBeforeUnmount } from 'vue';

const openingKeys = ['Enter', ' ', 'ArrowLeft', 'ArrowRight'];

const menuOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest('[role=menu]') : null;

/**
 * Keeps a menu within a menu open once somebody has chosen it by click, tap or key. The library closes
 * it as soon as the pointer passes over anything else on its way, or gets there in a single leap. Other
 * entries still take its place when they are chosen, and Escape or a click beside it closes both. A
 * menu that only opened below the pointer closes again, except on the way into it. For the component of
 * a menu that opens with it.
 */
export function useSteadySubmenus(): void {
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  /** The entry whose menu somebody has chosen. */
  let chosen: Element | null = null;

  const choose = ({ target }: Event) => {
    const entry = target instanceof Element ? target.closest('[role=menuitem]') : null;
    if (entry !== null) chosen = entry.getAttribute('aria-haspopup') === 'menu' ? entry : null;
  };
  document.addEventListener('click', choose, options);
  document.addEventListener(
    'keydown',
    (event) => {
      if (openingKeys.includes(event.key)) choose(event);
    },
    options,
  );

  const ignore = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const menu = menuOf(event.target);
    if (menu === null) return;
    const isHeld = chosen?.getAttribute('aria-expanded') === 'true' && menu === menuOf(chosen);
    const next = event.type === 'pointerleave' ? menuOf(event.relatedTarget) : null;
    if (isHeld || (next !== null && next !== menu)) event.stopPropagation();
  };
  document.addEventListener('pointermove', ignore, options);
  document.addEventListener('pointerleave', ignore, options);

  onBeforeUnmount(() => {
    listening.abort();
  });
}
