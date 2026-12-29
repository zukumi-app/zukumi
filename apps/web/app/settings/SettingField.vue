<script setup lang="ts">
import { settings, type PreferencesPatch, type SettingKey } from '@zukumi/model/service';
import { languages, sourceLanguage } from '~~/i18n/languages';
import type { SettingValues } from './setting-list';
import ShortcutEditor from './ShortcutEditor.vue';
import ToolChoice from './ToolChoice.vue';
import ToolsetList from './ToolsetList.vue';

/** One setting with the control that its description asks for. */
const { name, preferences, showsLevel } = defineProps<{
  name: SettingKey;
  preferences: SettingValues;
  /** Names the level the setting belongs to. */
  showsLevel: boolean;
}>();
const emit = defineEmits<{ change: [patch: PreferencesPatch] }>();

const text = useText();
const textFor = useComposedText();
const { locale } = useI18n();
const id = useId();
const definition = computed(() => settings[name]);
const label = computed(() => text(`settings.${name}.label`));
const hint = computed(() => text(`settings.${name}.hint`));
const isTranslated = computed(
  () => definition.value.control === 'language' && locale.value !== sourceLanguage,
);

const options = computed<{ value: string; label: string }[]>(() => {
  const setting = definition.value;
  if (setting.control === 'language') {
    return languages.map((language) => ({ value: language.code, label: language.name }));
  }
  if (setting.control !== 'choice') return [];
  return setting.values.map((value) => ({
    value,
    // Every choice has a text for each of its values, which a test checks.
    label: textFor(`settings.${name}.options.${value}`),
  }));
});
const chosen = computed(() =>
  definition.value.control === 'language' ? locale.value : plainValue(),
);

/** Only settings with a list of their own hold more than one word, and those have no choices. */
function plainValue(): string {
  const value = preferences[name];
  return typeof value === 'object' ? '' : String(value);
}

/** What the control returns is checked like everything that comes from outside. */
function change(value: unknown): void {
  const checked = definition.value.schema.safeParse(value);
  if (checked.success) emit('change', { [name]: checked.data });
}

function changeNumber(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  change(field.valueAsNumber);
  field.value = plainValue();
}
</script>

<template>
  <div class="flex flex-col gap-1">
    <USwitch
      v-if="definition.control === 'switch'"
      :key="locale"
      :ui="{ label: 'min-h-0 pointer-coarse:min-h-0' }"
      :model-value="preferences[name] === true"
      :label="label"
      :description="hint"
      @update:model-value="change"
    />
    <div v-else class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div class="min-w-0 flex-1 basis-56">
        <component
          :is="definition.control === 'number' ? 'label' : 'p'"
          :id="`${id}-label`"
          :for="definition.control === 'number' ? id : undefined"
          >{{ label }}</component
        >
        <div :id="`${id}-hint`" class="text-small text-ink-soft">
          <p>{{ hint }}</p>
          <p v-if="isTranslated">{{ text('language.unread') }}</p>
        </div>
      </div>
      <ShortcutEditor
        v-if="definition.control === 'shortcuts'"
        class="basis-full"
        @change="change"
      />
      <ToolChoice
        v-else-if="definition.control === 'tools'"
        class="basis-full"
        :preferences="preferences"
        @change="change"
      />
      <ToolsetList
        v-else-if="definition.control === 'toolsets'"
        class="basis-full"
        :preferences="preferences"
        @change="emit('change', $event)"
      />
      <UInput
        v-else-if="definition.control === 'number'"
        :id="id"
        type="number"
        inputmode="numeric"
        class="w-24"
        :model-value="Number(preferences[name])"
        :min="definition.min"
        :max="definition.max"
        :aria-describedby="`${id}-hint`"
        @change="changeNumber"
      />
      <USelect
        v-else-if="definition.control === 'language'"
        class="w-48"
        :items="options"
        :model-value="chosen"
        :aria-labelledby="`${id}-label`"
        :aria-describedby="`${id}-hint`"
        @update:model-value="change"
      />
      <URadioGroup
        v-else
        orientation="horizontal"
        variant="table"
        indicator="hidden"
        :ui="{ item: 'px-3 py-2' }"
        :items="options"
        :model-value="chosen"
        :aria-labelledby="`${id}-label`"
        :aria-describedby="`${id}-hint`"
        @update:model-value="change"
      />
    </div>
    <p v-if="showsLevel" class="text-small text-ink-soft">
      {{ text('mySpace.fromLevel', { level: text(`settings.level.options.${definition.level}`) }) }}
    </p>
  </div>
</template>
