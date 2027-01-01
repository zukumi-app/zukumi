<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue';
import { isCharacter } from '~/keyboard/early-keys';
import { isMac } from '~/keyboard/platform';
import BarButton from '~/look/BarButton.vue';
import { chosenIn, moveBetweenChoices } from '~/look/choice-keys';
import { besideField, resumeWriting } from './resume-writing';
import { panelOffset, panelPadding, useRoomySide } from './roomy-side';

/**
 * Button of the bar that opens a small panel with choices, on the side away from the objects. Without
 * room there it opens on the other side, never away from its button.
 */
const props = withDefaults(
  defineProps<{
    label: string;
    side: 'top' | 'bottom';
    description?: string | undefined;
    /** The panel is there to type something, so its field has the caret from the beginning. */
    startsInField?: boolean;
  }>(),
  { description: undefined, startsInField: false },
);
defineSlots<{ button: () => unknown; default: (props: { close: () => void }) => unknown }>();
const isOpen = shallowRef(false);
const resume = inject(resumeWriting, () => undefined);
const isBesideField = inject(besideField, false);
const panel = useTemplateRef<HTMLElement>('panel');
const opener = useTemplateRef<ComponentPublicInstance>('opener');
const side = useRoomySide(
  () => panel.value,
  () => (opener.value?.$el instanceof HTMLElement ? opener.value.$el : null),
  () => props.side,
);
const content = computed(() => ({
  side: side.value,
  sideOffset: panelOffset,
  collisionPadding: panelPadding,
  // Never over the header, rather over the objects.
  collisionBoundary: isOpen.value ? document.querySelector('[data-area="canvas"]') : null,
  // The bar moves with the board, without any event that tells of it.
  updatePositionStrategy: 'always' as const,
  onOpenAutoFocus: onOpened,
  onCloseAutoFocus: onClosed,
  onFocusOutside: onLeft,
  // Until the choices have loaded the panel itself has the focus.
  onKeydown,
}));

const isInPanel = (): boolean => panel.value?.contains(document.activeElement) === true;

/** The panel has opened, but nothing in it could take the focus so far. */
let isWaitingForChoices = false;

/** Content that came later than the focus would otherwise hear no key. */
function takeFocusAlong(): void {
  if (panel.value === null || isInPanel()) return;
  const held = document.activeElement;
  const isAround = held !== document.body && held?.contains(panel.value) === true;
  if (!isAround && !isWaitingForChoices) return;
  if (!returnToField()) panel.value.querySelector<HTMLElement>('button, input')?.focus();
  isWaitingForChoices = !isInPanel();
}

/** Whether the last choice here was made with the pointer. With the keyboard the focus goes back to the button. */
let isByPointer = false;

const observer = new ResizeObserver(takeFocusAlong);
watch(panel, (element) => {
  observer.disconnect();
  isWaitingForChoices = false;
  if (element === null) return;
  isByPointer = false;
  observer.observe(element);
});
onBeforeUnmount(() => {
  observer.disconnect();
});

function close(): void {
  isOpen.value = false;
  // At once, because the next character may come before the panel is gone.
  if (isByPointer || isBesideField) resume();
}

/** What takes characters. A slider is an input as well. */
const textField = 'input:not([type="range"]), textarea';

const firstField = (): HTMLInputElement | HTMLTextAreaElement | null =>
  panel.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>(textField) ?? null;

const isTouched = (): boolean => globalThis.matchMedia('(pointer: coarse)').matches;

/** A finger only opens its keyboard by touching the field. */
function returnToField(): boolean {
  const field = props.startsInField && !isTouched() ? firstField() : null;
  field?.focus();
  return field !== null;
}

/** A choice gives the focus to the field for a moment. */
function onLeft(event: Event): void {
  if (isBesideField) event.preventDefault();
}

function onPress(event: MouseEvent): void {
  const isInField = event.target instanceof Element && event.target.matches(textField);
  if (isBesideField && isTouched() && !isInField) event.preventDefault();
}

/** What has been typed counts, unless the field refuses it. */
async function onEnter({ target }: KeyboardEvent): Promise<void> {
  if (!isBesideField || !(target instanceof Element) || !target.matches(textField)) return;
  await nextTick();
  if (target.getAttribute('aria-invalid') !== 'true') close();
}

/** The next character goes where the caret is, or else where the person means it. */
function onCharacter(target: EventTarget | null): void {
  const isInField = target instanceof Element && target.matches(textField);
  // Whoever has chosen with the pointer goes on writing. The field takes the key that is on its way.
  if (isByPointer && !isInField) {
    resume();
    return;
  }
  isByPointer = false;
  const field = isInField ? null : firstField();
  // Not every browser gives a date the key that is on its way, and without it the date is another one.
  if (field === null || field.type === 'date') return;
  field.focus();
  // It replaces what is there, as if the person had come with the Tab key.
  field.select();
}

/** The first characters can come before the panel has the focus. */
function onEarlyKey(event: KeyboardEvent): void {
  if (isOpen.value && isCharacter(event, isMac) && event.key !== ' ') onCharacter(event.target);
}

function onKeydown(event: KeyboardEvent): void {
  const { key } = event;
  // The space bar presses the button in focus.
  if (isCharacter(event, isMac) && (key !== ' ' || isByPointer)) onCharacter(event.target);
  else isByPointer = false;
  if (event.defaultPrevented || panel.value === null) return;
  if (moveBetweenChoices(event, panel.value)) event.preventDefault();
  // A tooltip on the focused choice would otherwise take the first Escape.
  if (key === 'Escape') {
    event.preventDefault();
    close();
  }
}

/** Begins in the field that is meant, or else at what is chosen. */
function onOpened(event: Event): void {
  if (isInPanel()) {
    event.preventDefault();
    return;
  }
  // Without the focus the field would close the keyboard.
  if (returnToField() || (isBesideField && isTouched())) {
    event.preventDefault();
    return;
  }
  chosenIn(panel.value)?.focus();
  isWaitingForChoices = !isInPanel();
  if (!isWaitingForChoices) event.preventDefault();
}

function onClosed(event: Event): void {
  if (!isByPointer && !isBesideField) return;
  event.preventDefault();
  resume();
}
</script>

<template>
  <UPopover v-model:open="isOpen" :content="content">
    <BarButton
      ref="opener"
      :label="label"
      :is-quiet="isOpen"
      :aria-description="description"
      @keydown="onEarlyKey"
      ><slot name="button"
    /></BarButton>
    <template #content>
      <div
        ref="panel"
        class="flex max-h-(--reka-popover-content-available-height) w-max max-w-80 flex-col gap-2 overflow-y-auto p-2 [--bar-control:28px]"
        @pointerdown="isByPointer = true"
        @mousedown="onPress"
        @keydown.enter="onEnter"
        @click="returnToField"
      >
        <slot :close="close" />
      </div>
    </template>
  </UPopover>
</template>
