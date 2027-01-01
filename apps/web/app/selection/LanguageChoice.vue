<script setup lang="ts">
import { keysOf, type ObjectOf, type TextProps } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarPopover from './BarPopover.vue';
import ChoiceList from './ChoiceList.vue';
import { sharedValue } from './properties';
import { recognizedLanguage, type ProgramLanguage } from './recognized-language';

type Language = TextProps['language'];

/** What a program is written in. As long as nobody chooses, its plugin finds out. */
const { texts, side } = defineProps<{
  texts: readonly ObjectOf<'text'>[];
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ choose: [language: Language] }>();
const text = useText();

/** They are called the same everywhere. */
const names = {
  typescript: 'JavaScript, TypeScript',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  python: 'Python',
  shell: 'Shell',
} as const satisfies Record<ProgramLanguage, string>;

const chosen = computed(() => sharedValue(texts, 'language'));
const recognizedIn = inject(recognizedLanguage, () => null);
/** Undefined for several programs in different languages. */
const recognized = computed(() => {
  const [first, ...others] = new Set(texts.map(({ id }) => recognizedIn(id)));
  return first === null || first === undefined || others.length > 0 ? undefined : names[first];
});
const items = computed(() => [
  { value: 'auto' as const, label: text('text.automatic'), now: recognized.value },
  ...keysOf(names).map((value) => ({ value, label: names[value] })),
]);
const name = computed(() => items.value.find(({ value }) => value === chosen.value)?.label);
const label = computed(() =>
  name.value === undefined
    ? text('text.language')
    : text('text.languageNow', { language: name.value }),
);
</script>

<template>
  <BarPopover :side="side" :label="label">
    <template #button>
      <span class="flex items-center gap-1.5 text-small whitespace-nowrap">
        {{ name ?? text('text.language') }}
        <AppIcon name="chevron" />
      </span>
    </template>
    <template #default="{ close }">
      <ChoiceList
        :label="text('text.language')"
        :items="items"
        :chosen="chosen"
        @choose="
          emit('choose', $event);
          close();
        "
      />
    </template>
  </BarPopover>
</template>
