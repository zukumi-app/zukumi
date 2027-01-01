<script setup lang="ts">
import type { Right } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import SavingHint from '~/look/SavingHint.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import { isFixed, rightsToGive, type AccessEntry } from './access';

/** One person with access to a board, and what they may do there. */
const { entry, isReadOnly, isSaving, asksFirst } = defineProps<{
  entry: AccessEntry;
  isReadOnly?: boolean;
  isSaving: boolean;
  /** Whether the chosen change waits for a second click, because nobody could take it back. */
  asksFirst: boolean;
}>();
/** `null` takes the entry away. */
const emit = defineEmits<{ choose: [right: Right | null]; confirm: []; cancel: [] }>();

const text = useText();
const personName = usePersonName();
/** Only what makes a difference for this person. */
const items = computed(() =>
  rightsToGive(entry).map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const source = computed(() =>
  entry.right === 'none' ? text('share.source.banned') : text(`share.source.${entry.source}`),
);
</script>

<template>
  <li class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
    <PersonFigure
      :id="entry.person.id"
      :name="entry.person.name"
      :color="entry.person.color"
      :picture="entry.person.picture"
      class="h-10"
    />
    <div class="min-w-14 flex-1 max-sm:min-w-40">
      <p class="break-words">
        <bdi>{{ personName(entry.person) }}</bdi>
      </p>
      <p v-if="!isSaving" class="text-small text-ink-soft">
        {{ source }}
      </p>
      <SavingHint :is-saving="isSaving" />
    </div>
    <span v-if="isReadOnly || isFixed(entry)" class="text-small text-ink-soft">
      {{ text(`share.rights.${entry.right}`) }}
    </span>
    <USelect
      v-else
      :model-value="entry.right"
      :items="items"
      :aria-label="text('share.right', { name: personName(entry.person) })"
      class="min-w-36 shrink-0 max-sm:ms-13 sm:min-w-44"
      @update:model-value="emit('choose', $event)"
    />
    <button
      v-if="!isReadOnly && !isFixed(entry) && entry.entry !== null"
      type="button"
      class="grid size-9 pointer-coarse:size-11 place-items-center rounded-sm hover:bg-hover"
      :aria-label="text('share.remove', { name: personName(entry.person) })"
      @click="emit('choose', null)"
    >
      <AppIcon name="close" />
    </button>
    <div v-if="asksFirst" role="alert" class="flex w-full flex-col gap-2 rounded-md bg-sunken p-3">
      <p>{{ text('share.final', { name: personName(entry.person) }) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton color="error" :label="text('share.removeNow')" @click="emit('confirm')" />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="emit('cancel')"
        />
      </div>
    </div>
  </li>
</template>
