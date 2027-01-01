<script setup lang="ts">
import {
  levels,
  sections,
  settingKeys,
  type Level,
  type PreferencesPatch,
  type Section,
  type SettingKey,
} from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import DialogFrame from '~/look/DialogFrame.vue';
import { currentMe, refreshSession } from '~/session/session';
import { firstPlace } from './my-space';
import { nameKeyOf } from './place-name';
import SettingField from './SettingField.vue';
import {
  findSettings,
  hiddenButActive,
  initialValues,
  isInitial,
  isShownOn,
  offeredSettings,
  settingsAt,
  settingsIn,
  valuesOf,
} from './setting-list';
import SpacePreview from './SpacePreview.vue';
import { chooseWebGpu, usesWebGpu } from './web-gpu';
import WebGpuField from './WebGpuField.vue';
import { canUndo, undoLatest, type Step } from './undo-steps';

const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();
const formats = useFormats();
const store = usePreferences();

/** Where the person was led to, until they look for something themselves. */
const place = shallowRef(firstPlace.value);
const words = shallowRef('');
const search = computed({
  get: () => (place.value === null ? words.value : text(nameKeyOf(place.value))),
  set: (value) => {
    place.value = null;
    words.value = value;
  },
});
/** Everything the person has changed since this opened. */
const steps = shallowRef<readonly Step[]>([]);
const showsHidden = shallowRef(false);
const problem = shallowRef<unknown>(null);

const preferences = computed(() => currentMe.value?.preferences ?? null);
const level = computed(() => preferences.value?.level ?? 'simple');
const levelItems = computed(() =>
  levels.map((value) => ({
    value,
    label: text(`settings.level.options.${value}`),
    description: text(`mySpace.about.${value}`),
  })),
);
const offered = computed(() => offeredSettings(currentMe.value));
const matching = computed(() =>
  place.value === null
    ? findSettings(words.value, (key) => [
        text(`settings.${key}.label`),
        text(`settings.${key}.hint`),
        text(`settings.${key}.keywords`),
      ])
    : settingsAt(place.value),
);
const found = computed(() => matching.value.filter((key) => offered.value.includes(key)));
const isSearching = computed(() => search.value.trim() !== '');
/** Also on a lower level while it is on, so that nobody has to look for it. */
const showsWebGpu = computed(() => level.value === 'expert' || usesWebGpu.value);
/** The level has a place of its own. */
const shown = computed(() =>
  sections
    .map((section) => ({
      section,
      keys: settingsIn(section).filter(
        (key) => key !== 'level' && offered.value.includes(key) && isShownOn(key, level.value),
      ),
    }))
    .filter(({ keys }) => keys.length > 0),
);
const hidden = computed(() =>
  preferences.value === null ? [] : hiddenButActive(preferences.value),
);
const hiddenNames = computed(() =>
  new Intl.ListFormat(formats.value).format(
    hidden.value.map((key) => text(`settings.${key}.label`)),
  ),
);

const nameOf = (section: Section) => text(`mySpace.section.${section}`);
const areInitial = (keys: readonly SettingKey[]) => {
  const current = preferences.value;
  return current === null || keys.every((key) => isInitial(key, current));
};

async function save(patch: PreferencesPatch): Promise<void> {
  problem.value = null;
  try {
    await store.change(patch);
  } catch (error) {
    problem.value = error;
  }
}

function change(patch: PreferencesPatch): void {
  if (preferences.value === null) return;
  const keys = settingKeys.filter((key) => key in patch);
  steps.value = [...steps.value, valuesOf(keys, preferences.value)];
  void save(patch);
}

function chooseLevel(value: Level): void {
  change({ level: value });
}

function reset(keys: readonly SettingKey[]): void {
  change(initialValues(keys));
}

function resetAll(): void {
  reset(offered.value);
  chooseWebGpu(false);
}

function undo(keys: readonly SettingKey[]): void {
  const undone = undoLatest(steps.value, keys);
  steps.value = undone.steps;
  void save(undone.restored);
}

// The organization may allow something else by now.
void refreshSession();
</script>

<template>
  <DialogFrame :title="text('mySpace.title')" is-wide @close="emit('close')">
    <div v-if="preferences" class="grid gap-10 md:grid-cols-[288px_1fr]">
      <!-- Stays in sight, so that every change can be seen. A low window would cut it off. -->
      <div class="overview flex flex-col gap-6">
        <SpacePreview :preferences="preferences" />
        <URadioGroup
          :aria-label="text('settings.level.label')"
          :items="levelItems"
          :model-value="level"
          variant="card"
          @update:model-value="chooseLevel"
        />
        <!-- Without a picture there is nothing to choose. -->
        <USwitch
          v-if="currentMe?.picture"
          :label="text('mySpace.picture.label')"
          :description="text('mySpace.picture.hint')"
          :model-value="preferences.showOwnPicture"
          @update:model-value="save({ showOwnPicture: $event })"
        />
        <p class="text-small text-ink-soft">{{ text('mySpace.forYou') }}</p>
      </div>

      <div class="flex min-w-0 flex-col gap-10">
        <div class="flex flex-wrap gap-2">
          <UInput
            v-model="search"
            type="search"
            class="min-w-0 flex-1 basis-48"
            :placeholder="text('mySpace.search')"
            :aria-label="text('mySpace.search')"
          />
          <UButton
            color="neutral"
            variant="outline"
            :label="text('common.undo')"
            :disabled="steps.length === 0"
            @click="undo(settingKeys)"
          >
            <template #leading><AppIcon name="undo" /></template>
          </UButton>
        </div>
        <p v-if="problem" role="alert">{{ problemText(problem) }}</p>

        <template v-if="isSearching">
          <p role="status" class="text-small text-ink-soft">
            {{ text('mySpace.found', { count: found.length }) }}
          </p>
          <SettingField
            v-for="key in found"
            :key="key"
            :name="key"
            :preferences="preferences"
            shows-level
            @change="change"
          />
        </template>
        <template v-else>
          <section
            v-for="{ section, keys } in shown"
            :key="section"
            :aria-labelledby="`my-space-${section}`"
            class="flex flex-col gap-6"
          >
            <div class="flex items-center gap-1">
              <h2 :id="`my-space-${section}`" class="flex-1 text-title">
                {{ nameOf(section) }}
              </h2>
              <!-- Shown only while there is something to take back, or the focus is on them. They keep
                   their room. -->
              <BarButton
                class="not-focus:aria-disabled:invisible"
                :label="text('mySpace.undoIn', { section: nameOf(section) })"
                :disabled="!canUndo(steps, keys)"
                @click="undo(keys)"
              >
                <AppIcon name="undo" />
              </BarButton>
              <BarButton
                class="not-focus:aria-disabled:invisible"
                :label="text('mySpace.resetIn', { section: nameOf(section) })"
                :disabled="areInitial(keys)"
                @click="reset(keys)"
              >
                <AppIcon name="retry" />
              </BarButton>
            </div>
            <SettingField
              v-for="key in keys"
              :key="key"
              :name="key"
              :preferences="preferences"
              :shows-level="false"
              @change="change"
            />
            <WebGpuField v-if="section === 'board' && showsWebGpu" />
          </section>
          <section
            v-if="hidden.length > 0"
            :aria-label="text('mySpace.hidden')"
            class="flex flex-col gap-3 rounded-md bg-sunken p-4"
          >
            <p>{{ text('mySpace.stillActive', { names: hiddenNames, count: hidden.length }) }}</p>
            <template v-if="showsHidden">
              <SettingField
                v-for="key in hidden"
                :key="key"
                :name="key"
                :preferences="preferences"
                shows-level
                @change="change"
              />
            </template>
            <div class="flex flex-wrap gap-2">
              <UButton
                color="neutral"
                variant="outline"
                :label="text(showsHidden ? 'mySpace.hide' : 'mySpace.show')"
                :aria-expanded="showsHidden"
                @click="showsHidden = !showsHidden"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :label="text('mySpace.reset')"
                @click="reset(hidden)"
              />
            </div>
          </section>
          <UButton
            class="-ms-3 self-start"
            color="neutral"
            variant="ghost"
            :label="text('mySpace.resetAll')"
            :disabled="areInitial(offered) && !usesWebGpu"
            @click="resetAll"
          />
        </template>
      </div>
    </div>
  </DialogFrame>
</template>

<style scoped>
@media (width >= 768px) and (height >= 700px) {
  .overview {
    position: sticky;
    align-self: start;
    inset-block-start: 0;
  }
}
</style>
