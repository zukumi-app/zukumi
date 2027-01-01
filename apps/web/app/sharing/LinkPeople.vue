<script setup lang="ts">
import type { BoardSharing } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import type { SharingState } from './use-board-sharing';

const { state, sharing } = defineProps<{ state: SharingState; sharing: BoardSharing }>();
const text = useText();
const personName = usePersonName();
const { removed, isCopying } = state;

/** Only an open link lets the person come back. */
const usedLink = computed(() =>
  sharing.links.find(
    ({ id, state: linkState }) => id === removed.value?.link && linkState === 'active',
  ),
);
</script>

<template>
  <div v-if="sharing.people.length > 0 || removed" class="flex flex-col gap-1">
    <ul v-if="sharing.people.length > 0" :aria-label="text('links.people')">
      <li
        v-for="entry in sharing.people"
        :key="entry.person.id"
        class="flex min-h-11 items-center gap-3"
      >
        <PersonFigure
          :id="entry.person.id"
          :name="entry.person.name"
          :color="entry.person.color"
          :picture="entry.person.picture"
          class="h-10"
        />
        <div class="min-w-0 flex-1">
          <p class="break-words">
            <bdi>{{ personName(entry.person) }}</bdi>
          </p>
          <p class="text-small text-ink-soft">{{ text('links.through') }}</p>
        </div>
        <span class="text-small text-ink-soft">{{ text(`share.rights.${entry.right}`) }}</span>
        <!-- An account loses this right with the link. -->
        <button
          v-if="entry.person.label === 'guest'"
          type="button"
          class="grid size-9 pointer-coarse:size-11 place-items-center rounded-sm hover:bg-hover"
          :aria-label="text('share.remove', { name: personName(entry.person) })"
          :aria-disabled="state.isBusy(entry.person.id)"
          @click="state.remove(entry)"
        >
          <AppIcon name="close" />
        </button>
      </li>
    </ul>
    <div role="status" class="empty:sr-only">
      <template v-if="removed">
        <p>{{ text('share.removed', { name: personName(removed.person) }) }}</p>
        <template v-if="usedLink">
          <p>{{ text('links.canReturn') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            class="mt-2"
            :label="text('links.replaceNow')"
            :aria-disabled="isCopying || state.isBusy(usedLink.id)"
            @click="state.replace(usedLink.id)"
          />
        </template>
      </template>
    </div>
  </div>
</template>
