<script setup lang="ts">
import { showNotice } from '~/notice/notices';
import { dueChoices, dueRange, type DueChoices } from './due-dates';

/** Until when something has to be done. */
const { due } = defineProps<{ due: string | null }>();
const emit = defineEmits<{ change: [due: string | null] }>();
const text = useText();

const root = useTemplateRef<HTMLElement>('root');
const now = shallowRef(new Date());
const days = computed(() => dueChoices(now.value));
const choices = [
  { day: 'today', label: text('card.today') },
  { day: 'tomorrow', label: text('card.tomorrow') },
  { day: 'nextWeek', label: text('card.nextWeek') },
] as const;
const range = computed(() => dueRange(now.value, due));
const isOutside = shallowRef(false);
const outside = computed(() =>
  text('card.dueOutside', {
    first: range.value.min.slice(0, 4),
    last: range.value.max.slice(0, 4),
  }),
);
/** The browser reports every digit of a year as a date of its own. */
let isTyping = false;

const inputOf = (): HTMLInputElement | null => root.value?.querySelector('input') ?? null;

function choose(value: string | null): void {
  isOutside.value = false;
  if (value !== due) emit('change', value);
}

/** The menu may have been open since yesterday. */
function chooseDay(day: keyof DueChoices): void {
  now.value = new Date();
  choose(days.value[day]);
}

/** Takes what the field shows once it is complete. */
function finish(): void {
  isTyping = false;
  const input = inputOf();
  if (input === null) return;
  const { valid, rangeUnderflow, rangeOverflow } = input.validity;
  if (valid) choose(input.value === '' ? null : input.value);
  else isOutside.value = rangeUnderflow || rangeOverflow;
}

function onKeydown({ key }: KeyboardEvent): void {
  if (key === 'Enter') finish();
  else if (key !== 'Tab') isTyping = true;
}

/** A day chosen in the calendar counts at once. */
function onChange(): void {
  if (!isTyping) finish();
}

// Escape or a click on the board takes the field away without leaving it first, and its message too.
onBeforeUnmount(() => {
  if (isTyping) finish();
  if (isOutside.value) showNotice({ text: outside.value });
});
</script>

<template>
  <div ref="root">
    <UFormField :label="text('card.due')" :error="isOutside && outside">
      <div class="mb-2 flex flex-wrap gap-1">
        <UButton
          v-for="choice in choices"
          :key="choice.label"
          color="neutral"
          variant="outline"
          :label="choice.label"
          :aria-pressed="days[choice.day] === due"
          @click="chooseDay(choice.day)"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('card.noDue')"
          :aria-pressed="due === null"
          @click="choose(null)"
        />
      </div>
      <div
        @keydown="onKeydown"
        @pointerdown="isTyping = false"
        @change="onChange"
        @focusout="finish"
      >
        <UInput
          type="date"
          class="w-full"
          :min="range.min"
          :max="range.max"
          :model-value="due ?? ''"
        />
      </div>
    </UFormField>
  </div>
</template>
