<script setup lang="ts">
import { tipAt, type Tip } from './tip';
import { placeTip } from './tip-place';

/** The one tooltip of the page. Names keys and what a button without a visible name does. */
const delayMs = 500;
/** Time to move the pointer onto the tooltip, and for the next one to follow at once. */
const graceMs = 200;

interface Found {
  readonly element: Element;
  readonly tip: Tip;
}

const shown = shallowRef<Found | null>(null);
const box = useTemplateRef<HTMLElement>('box');
const place = shallowRef({ x: 0, y: 0 });
const id = useId();
let timer: ReturnType<typeof setTimeout> | undefined;
let closedAt = -Infinity;

function close(): void {
  clearTimeout(timer);
  if (shown.value === null) return;
  const { element } = shown.value;
  if (element.getAttribute('aria-describedby') === id) element.removeAttribute('aria-describedby');
  shown.value = null;
  closedAt = performance.now();
}

async function open(found: Found): Promise<void> {
  close();
  if (!found.element.isConnected) return;
  shown.value = found;
  await nextTick();
  if (box.value === null) return;
  // The name is known already, and something else may describe the element for good.
  if (
    found.tip.keys !== undefined &&
    found.tip.keys.length > 0 &&
    !found.element.hasAttribute('aria-describedby')
  ) {
    found.element.setAttribute('aria-describedby', id);
  }
  const page = { width: innerWidth, height: innerHeight };
  const anchor = found.element.getBoundingClientRect();
  place.value = placeTip(
    anchor,
    box.value.getBoundingClientRect(),
    page,
    found.tip.side ?? 'bottom',
  );
}

function onPointerover({ target, pointerType }: PointerEvent): void {
  if (pointerType === 'touch') return;
  clearTimeout(timer);
  if (target instanceof Node && box.value?.contains(target) === true) return;
  const found = tipAt(target);
  if (found !== null) openSoon(found);
  else if (shown.value !== null) timer = setTimeout(close, graceMs);
}

function openSoon(found: Found): void {
  if (found.element === shown.value?.element) return;
  const isNext = shown.value !== null || performance.now() - closedAt < graceMs;
  timer = setTimeout(() => void open(found), isNext ? 0 : delayMs);
}

function onFocusin({ target }: FocusEvent): void {
  const found = tipAt(target);
  if (found?.element.matches(':focus-visible') !== true) close();
  else void open(found);
}

/** A finger has no other way to learn why a button does nothing. */
function onClick({ target }: MouseEvent): void {
  const found = tipAt(target);
  if (found?.element.getAttribute('aria-disabled') === 'true') void open(found);
}

function onKeydown({ key }: KeyboardEvent): void {
  if (key === 'Escape') close();
}

const listening = new AbortController();
onMounted(() => {
  const options = { signal: listening.signal, capture: true, passive: true };
  document.addEventListener('pointerover', onPointerover, options);
  document.addEventListener('pointerdown', close, options);
  document.addEventListener('click', onClick, options);
  document.addEventListener('wheel', close, options);
  document.addEventListener('focusin', onFocusin, options);
  document.addEventListener('focusout', close, options);
  document.addEventListener('keydown', onKeydown, options);
});
onBeforeUnmount(() => {
  listening.abort();
  close();
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="shown"
      :id="id"
      ref="box"
      role="tooltip"
      class="tip floating fixed top-0 left-0 z-50 flex max-w-[calc(100vw-16px)] items-center gap-2 rounded-sm px-2.5 py-1 text-small select-none"
      :style="{ transform: `translate(${place.x}px, ${place.y}px)` }"
    >
      <span class="min-w-0 break-words">{{ shown.tip.text }}</span>
      <span v-if="shown.tip.keys?.length" class="flex shrink-0 gap-0.5">
        <kbd
          v-for="{ value, ...spoken } in shown.tip.keys"
          :key="value"
          v-bind="spoken"
          class="grid h-5 min-w-5 place-items-center rounded-sm border border-line px-1 text-tiny"
          >{{ value }}</kbd
        >
      </span>
    </div>
  </Teleport>
</template>
