<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import StripBar from '~/look/StripBar.vue';
import { usePersonName } from '~/people/use-person-name';
import type { Presentation } from './use-presentation';

/** Tells who presents which slide. Everybody decides here whether to look, one person turns the pages. */
const { presentation, isFull, isLaserOn } = defineProps<{
  presentation: Presentation;
  isFull: boolean;
  /** Null while nobody may point with it. */
  isLaserOn: boolean | null;
}>();
const emit = defineEmits<{ full: [isOn: boolean]; notes: []; laser: [] }>();
const text = useText();
const personName = usePersonName();
const forward = useTemplateRef<HTMLButtonElement>('forward');

const { presenter, number, count, title, call, isWatching, isPresenting, isStartedHere } =
  presentation;
const name = computed(() => (presenter.value === null ? '' : personName(presenter.value)));
const place = computed(() => {
  if (number.value === null) return text('presentation.gone');
  const where = { number: number.value, count: count.value };
  return isFull || title.value === null
    ? text('presentation.slide', where)
    : text('presentation.titled', { ...where, title: title.value });
});
const isAnnounced = computed(() => call.value?.type === 'announced');

// Whoever has just started wants to go on with the space bar.
onMounted(() => {
  if (isStartedHere.value) forward.value?.focus({ preventScroll: true });
});
</script>

<template>
  <StripBar :label="text('presentation.title')" data-area="presentation">
    <template v-if="!isWatching">
      <p class="px-2 py-2">
        <!-- Said once. The seconds would interrupt a screen reader every time. -->
        <span role="alert">
          {{ text(isAnnounced ? 'presentation.announced' : 'presentation.by', { name }) }}
        </span>
        <span v-if="call?.type === 'announced'" aria-hidden="true" class="ms-2 tabular-nums">
          {{ call.seconds }}
        </span>
      </p>
      <div class="flex flex-wrap justify-center">
        <button type="button" class="control" @click="presentation.join">
          {{ text('presentation.watch') }}
        </button>
        <button v-if="isAnnounced" type="button" class="control" @click="presentation.leave">
          {{ text('follow.stay') }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="flex min-w-0 items-center">
        <button
          v-if="isPresenting"
          type="button"
          class="control icon"
          :aria-label="text('presentation.previous')"
          :title="text('presentation.previous')"
          :aria-disabled="number === 1"
          @click="presentation.turn(-1)"
        >
          <AppIcon name="chevron" class="rotate-90" />
        </button>
        <p class="min-w-0 px-2 py-2 break-words">
          <span v-if="!isPresenting && !isFull" class="me-1.5">{{
            text('presentation.by', { name })
          }}</span>
          <span role="status" class="tabular-nums">{{ place }}</span>
        </p>
        <button
          v-if="isPresenting"
          ref="forward"
          type="button"
          class="control icon"
          :aria-label="text('presentation.next')"
          :title="text('presentation.next')"
          :aria-disabled="number === count"
          @click="presentation.turn(1)"
        >
          <AppIcon name="chevron" class="-rotate-90" />
        </button>
      </div>
      <div class="flex flex-wrap justify-center">
        <button
          v-if="isPresenting && isLaserOn !== null"
          type="button"
          class="control icon"
          :aria-label="text('commands.laser')"
          :title="text('commands.laser')"
          :aria-pressed="isLaserOn"
          @click="emit('laser')"
        >
          <AppIcon name="laser" />
        </button>
        <button type="button" class="control" @click="emit('full', !isFull)">
          {{ text(isFull ? 'presentation.leaveFull' : 'presentation.full') }}
        </button>
        <template v-if="!isFull">
          <button v-if="isPresenting" type="button" class="control" @click="emit('notes')">
            {{ text('presentation.notes.title') }}
          </button>
          <button v-if="isPresenting" type="button" class="control" @click="presentation.end">
            {{ text('presentation.end') }}
          </button>
          <button v-else type="button" class="control" @click="presentation.leave">
            {{ text('presentation.leave') }}
          </button>
        </template>
      </div>
    </template>
  </StripBar>
</template>

<style scoped>
.control {
  border-radius: var(--sr-rounded-sm);
  font-size: var(--sr-typography-label-font-size);
  font-weight: var(--sr-typography-label-font-weight);
  min-block-size: 36px;
  padding-inline: 10px;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.icon {
  display: grid;
  min-inline-size: 36px;
  padding-inline: 0;
  place-items: center;
}

.icon[aria-pressed='true'] {
  background: var(--sr-color-active);
  color: var(--sr-color-on-active);
}

.icon[aria-disabled='true'] {
  opacity: 0.5;
}

@media (pointer: coarse) {
  .control {
    min-block-size: 44px;
  }

  .icon {
    min-inline-size: 44px;
  }
}
</style>
