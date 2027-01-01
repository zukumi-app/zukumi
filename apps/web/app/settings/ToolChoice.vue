<script setup lang="ts">
import { isMac } from '~/keyboard/platform';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { toolCommands, toolsFor } from '~/toolbar/chosen-tools';
import { moved } from '~/toolbar/moving-tools';
import { isShownOn, type SettingValues } from './setting-list';

/** Which tools the toolbar shows, and in which order. */
const { preferences } = defineProps<{ preferences: SettingValues }>();
const emit = defineEmits<{ change: [tools: string[]] }>();

const text = useText();
const isTouched = globalThis.matchMedia('(pointer: coarse)').matches;

/** Only from the level on that lets people arrange the toolbar where it is. */
const arranging = computed(() => {
  if (!isShownOn('tools', preferences.level)) return null;
  return isTouched
    ? text('toolChoice.arrangeByTouch')
    : text('toolChoice.arrange', { key: text(isMac ? 'keys.option' : 'keys.alt') });
});

const chosen = computed<string[]>(() => toolsFor(preferences.tools).map(({ name }) => name));
const entries = computed(() => {
  const isShown = (name: string) => chosen.value.includes(name);
  const place = (name: string) => (isShown(name) ? chosen.value.indexOf(name) : Infinity);
  return toolCommands
    .toSorted((a, b) => place(a.name) - place(b.name))
    .map(({ name }) => ({
      name,
      label: text(`commands.${name}`),
      isShown: isShown(name),
      isFirst: place(name) === 0,
      isLast: place(name) === chosen.value.length - 1,
    }));
});

function toggle(name: string, isShown: boolean | 'indeterminate'): void {
  emit(
    'change',
    isShown === true ? [...chosen.value, name] : chosen.value.filter((other) => other !== name),
  );
}
</script>

<template>
  <div>
    <p v-if="arranging !== null" class="mb-3 text-small text-ink-soft">{{ arranging }}</p>
    <ul class="flex flex-col">
      <li
        v-for="{ name, label, isShown, isFirst, isLast } in entries"
        :key="name"
        class="flex min-h-10 items-center gap-1 border-t border-line pointer-coarse:min-h-11"
      >
        <!-- Without it nobody could leave another tool. -->
        <UCheckbox
          class="flex-1"
          :model-value="isShown"
          :disabled="name === 'select'"
          :label="label"
          @update:model-value="toggle(name, $event)"
        />
        <template v-if="isShown">
          <BarButton
            :label="text('toolChoice.earlier', { tool: label })"
            :disabled="isFirst"
            @click="emit('change', moved(chosen, name, -1))"
          >
            <AppIcon name="chevron" class="rotate-180" />
          </BarButton>
          <BarButton
            :label="text('toolChoice.later', { tool: label })"
            :disabled="isLast"
            @click="emit('change', moved(chosen, name, 1))"
          >
            <AppIcon name="chevron" />
          </BarButton>
        </template>
      </li>
    </ul>
  </div>
</template>
