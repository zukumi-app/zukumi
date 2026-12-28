<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { PreferencesPatch } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { presetNames, presets, toolsFor } from '~/toolbar/chosen-tools';
import { isSameChoice } from '~/toolbar/moving-tools';
import type { SettingValues } from './setting-list';

/** Chooses all tools at once. The present choice can be kept under a name. */
const { preferences } = defineProps<{ preferences: SettingValues }>();
const emit = defineEmits<{ change: [patch: PreferencesPatch] }>();

const text = useText();
const name = shallowRef('');

const current = computed<string[]>(() =>
  toolsFor(preferences.level, preferences.tools).map((tool) => tool.name),
);
/** Without a set of the given name. */
const without = (unwanted: string) =>
  preferences.toolsets
    .filter((set) => set.name !== unwanted)
    .map((set) => ({ name: set.name, tools: [...set.tools] }));
const isFull = computed(() => preferences.toolsets.length >= limits.ownToolsets);
const isKnown = computed(() => preferences.toolsets.some((set) => set.name === name.value.trim()));

/** A name that exists already is given to the present choice. */
function save(): void {
  const wanted = name.value.trim();
  if (wanted === '' || (isFull.value && !isKnown.value)) return;
  emit('change', { toolsets: [...without(wanted), { name: wanted, tools: current.value }] });
  name.value = '';
}

function remove(removed: string): void {
  emit('change', { toolsets: without(removed) });
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="preset in presetNames"
        :key="preset"
        color="neutral"
        variant="outline"
        :label="text(`toolset.${preset}`)"
        :aria-pressed="isSameChoice(presets[preset], current)"
        class="aria-pressed:bg-active aria-pressed:text-on-active"
        @click="emit('change', { tools: [...presets[preset]] })"
      />
    </div>
    <ul v-if="preferences.toolsets.length > 0" class="flex flex-col">
      <li
        v-for="set in preferences.toolsets"
        :key="set.name"
        class="flex items-center gap-2 border-t border-line py-1"
      >
        <UButton
          color="neutral"
          variant="ghost"
          class="min-w-0 flex-1 justify-start aria-pressed:bg-active aria-pressed:text-on-active"
          :label="set.name"
          :aria-pressed="isSameChoice(set.tools, current)"
          @click="emit('change', { tools: [...set.tools] })"
        />
        <BarButton :label="text('toolChoice.remove', { name: set.name })" @click="remove(set.name)">
          <AppIcon name="trash" />
        </BarButton>
      </li>
    </ul>
    <form class="flex flex-wrap items-end gap-2" @submit.prevent="save">
      <UFormField :label="text('toolChoice.name')" class="flex-1 basis-48">
        <UInput v-model="name" class="w-full" :maxlength="limits.toolsetNameCharacters" />
      </UFormField>
      <UButton
        type="submit"
        color="neutral"
        variant="outline"
        :label="text('toolChoice.save')"
        :disabled="name.trim() === '' || (isFull && !isKnown)"
      />
    </form>
    <p v-if="isFull" class="text-small text-ink-soft">
      {{ text('toolChoice.full', { count: limits.ownToolsets }) }}
    </p>
  </div>
</template>
