<script setup lang="ts">
import { usePersonName } from '~/people/use-person-name';
import type { ChangedEntry } from './use-access-changes';

/** Says what somebody may do after the last change, and offers to take it back. */
const { changed } = defineProps<{ changed: ChangedEntry | null }>();
const emit = defineEmits<{ undo: [changed: ChangedEntry] }>();

const text = useText();
const personName = usePersonName();
</script>

<template>
  <!-- Always there, because screen readers only announce what changes in a place they know. -->
  <div role="status" class="flex flex-wrap items-center gap-2">
    <template v-if="changed">
      {{
        changed.now === null
          ? text('share.entryRemoved', { name: personName(changed.person) })
          : text('share.changed', {
              name: personName(changed.person),
              right: text(`share.rights.${changed.now}`),
            })
      }}
      <template v-if="changed.byLink">
        {{ text('share.leftByLink', { right: text(`share.rights.${changed.byLink}`) }) }}
      </template>
      <UButton
        v-if="changed.canUndo"
        color="neutral"
        variant="ghost"
        :label="text('common.undo')"
        @click="emit('undo', changed)"
      />
    </template>
  </div>
</template>
