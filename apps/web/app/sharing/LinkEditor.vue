<script setup lang="ts">
import {
  longestUnusedHours,
  type BoardSharing,
  type ShareLink,
  type ShareLinkWish,
} from '@zukumi/model/service';
import {
  changeOf,
  draftOf,
  isWithin,
  longestDaysFor,
  rightsWithin,
  type LinkChoice,
  type LinkDraft,
} from './links';
import LinkTermsFields from './LinkTermsFields.vue';

/** Changes a link that exists. It applies at once to everybody who uses it. */
const { link, limits, isBusy } = defineProps<{
  link: ShareLink;
  limits: BoardSharing['limits'];
  isBusy: boolean;
}>();
const emit = defineEmits<{ save: [wish: ShareLinkWish]; cancel: [] }>();
const text = useText();

const openedAt = Date.now();
const before = draftOf(link, limits, openedAt);
const draft = shallowRef<LinkDraft>(before);
const longestDays = longestDaysFor(link, limits, openedAt);
const hasTried = shallowRef(false);

const areDaysWrong = computed(() => hasTried.value && !isWithin(draft.value.days, longestDays));
const areHoursWrong = computed(() => {
  const { unusedHours } = draft.value;
  return hasTried.value && unusedHours !== null && !isWithin(unusedHours, longestUnusedHours);
});

function choose(change: LinkChoice): void {
  draft.value = { ...draft.value, ...change };
}

function save(): void {
  if (isBusy) return;
  hasTried.value = true;
  const times = { longestDays, now: Date.now() };
  const wish = changeOf(link, { before, after: draft.value }, times);
  if (wish !== null) emit('save', wish);
}
</script>

<template>
  <form class="flex flex-col gap-3" novalidate @submit.prevent="save">
    <div class="flex flex-wrap items-start gap-2">
      <LinkTermsFields
        :model-value="draft"
        :rights="rightsWithin(limits)"
        :longest-days="longestDays"
        :is-wrong="areDaysWrong"
        @update:model-value="choose"
      />
      <UFormField
        v-if="draft.unusedHours !== null && link.state === 'active'"
        :label="text('links.unusedHours')"
        :error="areHoursWrong ? text('links.hoursOutOfRange', { max: longestUnusedHours }) : false"
        class="min-w-48 flex-1"
      >
        <UInput
          :model-value="draft.unusedHours"
          :model-modifiers="{ number: true }"
          type="number"
          inputmode="numeric"
          min="1"
          :max="longestUnusedHours"
          required
          class="w-full"
          @update:model-value="draft = { ...draft, unusedHours: $event }"
        />
      </UFormField>
    </div>
    <div class="flex flex-wrap gap-2">
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.cancel')"
        @click="emit('cancel')"
      />
      <UButton type="submit" :label="text('links.save')" :aria-disabled="isBusy" />
    </div>
  </form>
</template>
