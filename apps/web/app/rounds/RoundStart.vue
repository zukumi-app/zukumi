<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';
import type { Id } from '@zukumi/model';
import type { RoundPreview, RoundSettings } from '@zukumi/model/service';
import { timerSuggestions } from '~/workshop/duration';
import { useAttempt } from '~/workshop/use-attempt';
import { previewRound } from './routes';
import { settingsFrom, startWarnings, wholeBoard, wholeView } from './start-choice';
import type { StartPlaces } from './start-places';

/**
 * Everything about a round that is fixed from its start. Only the names have to be decided, the rest
 * has usual values.
 */
const { board, present, places, mayOpenForAll, isOpenForAll, start, openForAll } = defineProps<{
  board: Id;
  /** Number of people here. Whoever comes or goes changes what there is to know before the start. */
  present: number;
  places: StartPlaces;
  /** Whether the person may let those edit who may only comment. */
  mayOpenForAll: boolean;
  isOpenForAll: boolean;
  start: (settings: RoundSettings) => Promise<void>;
  openForAll: () => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

const more = useId();

/** Selects cannot hold an empty value. */
const unlimited = 0;

const isMoreOpen = shallowRef(false);
const place = shallowRef<string>(wholeBoard);
const minutes = shallowRef<number>(unlimited);
const names = shallowRef<RoundSettings['names']>('shown');
const others = shallowRef<RoundSettings['others']>('sheets');
const preview = shallowRef<RoundPreview | null>(null);

const settings = computed(() =>
  settingsFrom(
    {
      place: place.value,
      minutes: minutes.value === unlimited ? null : minutes.value,
      names: names.value,
      others: others.value,
    },
    places.view,
  ),
);
const placeItems = computed(() => [
  { value: wholeBoard, label: text('rounds.area.board') },
  { value: wholeView, label: text('rounds.area.view') },
  ...places.frames.map(({ id, title }) => ({
    value: id,
    label: title === '' ? text('rounds.area.unnamed') : text('rounds.area.frame', { name: title }),
  })),
]);
const minuteItems = computed(() => [
  ...timerSuggestions.map((count) => ({
    value: count,
    label: text('rounds.duration.minutes', { count }),
  })),
  { value: unlimited, label: text('rounds.duration.unlimited') },
]);
const nameItems = computed(() =>
  (['shown', 'withheld', 'anonymous'] as const).map((value) => ({
    value,
    label: text(`rounds.names.${value}`),
  })),
);
const otherItems = computed(() =>
  (['sheets', 'count'] as const).map((value) => ({ value, label: text(`rounds.others.${value}`) })),
);
const warnings = computed(() =>
  preview.value === null ? [] : startWarnings({ names: names.value }, preview.value),
);

let lastAsked = 0;

/** The warnings help to decide. Without them the round can start all the same. */
watch(
  [settings, () => isOpenForAll, () => present],
  async () => {
    const asked = ++lastAsked;
    const answer = await previewRound(board, settings.value).catch(() => null);
    // An older answer does not know who has come or may write since.
    if (asked === lastAsked) preview.value = answer;
  },
  { immediate: true },
);

async function begin(): Promise<void> {
  if (await attempt(() => start(settings.value))) emit('close');
}
</script>

<template>
  <DialogFrame
    :title="text('rounds.title')"
    :description="text('rounds.hint')"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-4" @submit.prevent="begin">
      <URadioGroup v-model="names" :legend="text('rounds.names.label')" :items="nameItems" />
      <div role="status" class="flex flex-col gap-2 text-small">
        <p v-if="names !== 'shown'">{{ text('rounds.promise.hidden') }}</p>
        <p>{{ text(`rounds.promise.${names}`) }}</p>
        <p v-if="names === 'anonymous'">{{ text('rounds.others.anonymous') }}</p>
        <p v-if="names !== 'shown'">{{ text('rounds.promise.pointers') }}</p>
        <p v-if="names === 'anonymous'" class="text-ink-soft">{{ text('rounds.promise.limit') }}</p>
        <p v-for="warning in warnings" :key="warning" class="warning">
          {{ text(`rounds.warning.${warning}`) }}
        </p>
        <div v-if="preview && preview.cannotWrite > 0" class="warning flex flex-col gap-2">
          <p>{{ text('rounds.warning.cannotWrite', { count: preview.cannotWrite }) }}</p>
          <div v-if="mayOpenForAll && !isOpenForAll">
            <UButton
              color="neutral"
              variant="outline"
              :label="text('rounds.openForAll')"
              :disabled="isBusy"
              @click="attempt(openForAll)"
            />
          </div>
        </div>
      </div>
      <div>
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('rounds.more')"
          :aria-expanded="isMoreOpen"
          :aria-controls="more"
          @click="isMoreOpen = !isMoreOpen"
        />
      </div>
      <div v-show="isMoreOpen" :id="more" class="flex flex-col gap-4">
        <div class="flex flex-wrap gap-4">
          <UFormField :label="text('rounds.area.label')" class="min-w-48 flex-1">
            <USelect v-model="place" :items="placeItems" class="w-full" />
          </UFormField>
          <UFormField :label="text('rounds.duration.label')" class="min-w-36 flex-1">
            <USelect v-model="minutes" :items="minuteItems" class="w-full" />
          </UFormField>
        </div>
        <URadioGroup
          v-if="names !== 'anonymous'"
          v-model="others"
          :legend="text('rounds.others.label')"
          :items="otherItems"
        />
      </div>
      <div><UButton type="submit" :label="text('rounds.start')" :disabled="isBusy" /></div>
    </form>
  </DialogFrame>
</template>

<style scoped>
.warning {
  background: var(--zk-color-signal-soft);
  border-radius: var(--zk-rounded-sm);
  color: var(--zk-color-on-signal-soft);
  padding: 8px 12px;
}
</style>
