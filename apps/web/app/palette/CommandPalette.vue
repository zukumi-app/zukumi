<script setup lang="ts">
import { settings, type SettingKey } from '@zukumi/model/service';
import { commands } from '~/commands';
import { isAvailable, isIdle, type BoardAction, type CommandContext } from '~/commands/command';
import { labelKeyOf } from '~/commands/label';
import type { KeyCap } from '~/look/key-cap';
import KeyCaps from '~/look/KeyCaps.vue';
import { showNotice } from '~/notice/notices';
import { ownHabits } from '~/session/habits';
import { isPluginOn } from '~/session/plugins';
import { currentMe } from '~/session/session';
import { openMySpace } from '~/settings/my-space';
import { offeredSettings } from '~/settings/setting-list';
import { presetNames, presets } from '~/toolbar/chosen-tools';
import { buildingBlocks, isUseful, type BuildingBlock } from '~/insert/building-blocks';
import { useBlockTexts } from '~/insert/use-block-texts';
import { findItems, type PaletteItem } from './find-items';
import { recentItems, rememberItem } from './recent-items';

interface Item extends PaletteItem {
  readonly keys: readonly KeyCap[];
  /** The present value of a setting. */
  readonly value: string | null;
  /** Shown, but without an effect right now. */
  readonly isIdle?: boolean;
  readonly run: () => void;
}

/** Finds every command and every setting by its name and carries it out. */
const { context } = defineProps<{ context: CommandContext }>();
const emit = defineEmits<{
  act: [action: BoardAction];
  insert: [block: BuildingBlock];
  close: [];
}>();

const text = useText();
const textFor = useComposedText();
const problemText = useProblemText();
const { keysOf } = useKeyNames();
const preferences = usePreferences();
const id = useId();
const list = useTemplateRef<HTMLElement>('list');

const search = shallowRef('');
const chosen = shallowRef(0);
const recent = recentItems(ownHabits);

const textsOf = useBlockTexts();
/** Commands that choose a tool are found with the same words as the tool. */
const wordsOf = computed(
  () =>
    new Map<string, string>([
      ...buildingBlocks.map(
        ({ name }) => [name === 'stroke' ? 'pen' : name, textsOf(name).words] as const,
      ),
      ['hidden_writing', text('commandWords.hidden_writing')],
    ]),
);
/** What only stands under "Insert more". */
const blockItems = computed<Item[]>(() => {
  if (!context.mayEdit) return [];
  const named = new Set<string>(commands.map(({ name }) => name));
  return buildingBlocks
    .filter(({ name }) => !named.has(name) && isUseful(name, isPluginOn))
    .map(({ name }) => ({
      id: `insert:${name}`,
      ...textsOf(name),
      keys: [],
      value: null,
      run: () => {
        emit('insert', name);
      },
    }));
});
const commandItems = computed<Item[]>(() =>
  commands
    .filter((command) => command.isForKeysOnly !== true && isAvailable(command, context))
    .map(({ name, action }) => ({
      isIdle: isIdle({ action }, context),
      id: name,
      label: text(labelKeyOf(name, context)),
      words: wordsOf.value.get(name) ?? '',
      keys: keysOf(name),
      value: null,
      run: () => {
        emit('act', action);
      },
    })),
);
const settingItems = computed<Item[]>(() => offeredSettings(currentMe.value).map(settingItem));
/** Changes all tools of the toolbar at once. */
const toolsetItems = computed<Item[]>(() => {
  if (!context.mayEdit) return [];
  const own = currentMe.value?.preferences.toolsets ?? [];
  return [
    ...presetNames.map((preset) => toolsetItem(text(`toolset.${preset}`), presets[preset])),
    ...own.map(({ name, tools }) => toolsetItem(name, tools)),
  ];
});
const found = computed(() =>
  findItems(
    search.value,
    [...commandItems.value, ...blockItems.value, ...toolsetItems.value, ...settingItems.value],
    recent,
  ),
);
watch(search, () => {
  chosen.value = 0;
});

function toolsetItem(name: string, tools: readonly string[]): Item {
  return {
    id: `toolset:${name}`,
    label: text('palette.toolset', { name }),
    words: text('settings.toolsets.label'),
    keys: [],
    value: null,
    run: () => {
      change('tools', [...tools]);
    },
  };
}

/** Settings with two values change at once, the others open at their place. */
function settingItem(key: SettingKey): Item {
  const setting = settings[key];
  const label = text(`settings.${key}.label`);
  const current = currentMe.value?.preferences[key];
  const item = { id: `setting:${key}`, label, words: text(`settings.${key}.keywords`), keys: [] };
  if (setting.control === 'switch') {
    return {
      ...item,
      value: text(current === true ? 'palette.on' : 'palette.off'),
      run: () => {
        change(key, current !== true);
      },
    };
  }
  if (setting.control === 'choice') {
    const values: readonly string[] = setting.values;
    const next = values.find((value) => value !== current);
    return {
      ...item,
      value: textFor(optionKey(key, current)),
      run: () => {
        if (values.length === 2) change(key, next);
        else open(key);
      },
    };
  }
  return {
    ...item,
    value: null,
    run: () => {
      open(key);
    },
  };
}

function optionKey(key: SettingKey, value: unknown): string {
  return `settings.${key}.options.${String(value)}`;
}

function open(key: SettingKey): void {
  emit('close');
  openMySpace(key);
}

function change(key: SettingKey, value: unknown): void {
  emit('close');
  preferences.change({ [key]: value }).catch((error: unknown) => {
    showNotice({ text: problemText(error) });
  });
}

function run(item: Item | undefined): void {
  if (item === undefined || item.isIdle === true) return;
  rememberItem(ownHabits, item.id);
  item.run();
}

function onKeydown(event: KeyboardEvent): void {
  const count = found.value.length;
  if (event.isComposing || count === 0) return;
  if (event.key === 'Enter') run(found.value[chosen.value]);
  else if (event.key === 'ArrowDown') chosen.value = (chosen.value + 1) % count;
  else if (event.key === 'ArrowUp') chosen.value = (chosen.value - 1 + count) % count;
  else return;
  event.preventDefault();
  void nextTick(() => {
    list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  });
}

/** The page decides where the focus goes, because a command can open something itself. */
function keepFocus(event: Event): void {
  event.preventDefault();
}
</script>

<template>
  <UModal
    open
    :title="text('palette.title')"
    :content="{ onCloseAutoFocus: keepFocus }"
    :ui="{
      content: 'top-[12dvh] max-h-[70dvh] translate-y-0',
      header: 'sr-only',
      body: 'p-3 sm:p-3',
    }"
    @update:open="emit('close')"
  >
    <template #body>
      <div class="flex flex-col gap-2">
        <UInput
          v-model="search"
          autofocus
          class="w-full"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          :aria-controls="`${id}-list`"
          :aria-activedescendant="found.length > 0 ? `${id}-${chosen}` : undefined"
          :aria-label="text('palette.search')"
          :placeholder="text('palette.search')"
          @keydown="onKeydown"
        />
        <p v-if="found.length === 0" role="status" class="px-3 py-2 text-ink-soft">
          {{ text('palette.nothing') }}
        </p>
        <ul
          :id="`${id}-list`"
          ref="list"
          role="listbox"
          :aria-label="text('palette.results')"
          class="max-h-[50dvh] overflow-y-auto"
        >
          <li
            v-for="(item, index) in found"
            :id="`${id}-${index}`"
            :key="item.id"
            role="option"
            :aria-selected="index === chosen"
            :aria-disabled="item.isIdle"
            class="flex aria-disabled:cursor-default aria-disabled:text-on-disabled min-h-10 cursor-pointer items-center gap-3 rounded-sm px-3 aria-selected:bg-hover pointer-coarse:min-h-11"
            @pointermove="chosen = index"
            @click="run(item)"
          >
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <span v-if="item.value" class="text-small text-ink-soft">{{ item.value }}</span>
            <KeyCaps v-if="item.keys.length > 0" :keys="item.keys" />
          </li>
        </ul>
      </div>
    </template>
  </UModal>
</template>
