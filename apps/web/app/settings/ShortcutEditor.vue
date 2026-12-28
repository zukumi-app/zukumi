<script setup lang="ts">
import { without } from '@zukumi/model';
import type { CommandName } from '~/commands';
import { changeableCommands, pressedChord, problemOf, withKeys } from '~/commands/changing-keys';
import { capsOf } from '~/commands/shown-chord';
import { keysFor, type OwnKeys } from '~/commands/own-keys';
import { isMac } from '~/keyboard/platform';
import KeyCaps from '~/look/KeyCaps.vue';
import { ownKeys } from '~/session/session';

type Chord = Exclude<OwnKeys[string], null>;

/** Lists every command whose keys can be chosen. One of them is changed at a time. */
const emit = defineEmits<{ change: [own: OwnKeys] }>();

const text = useText();
const { capOf } = useKeyNames();
const isOpen = shallowRef(false);
const changing = shallowRef<CommandName | null>(null);
/** Pressed, but in the way of something else. */
const refused = shallowRef<Chord | 'unusable' | null>(null);
const field = useTemplateRef<HTMLButtonElement[]>('field');
const list = useTemplateRef<HTMLElement>('list');

const entries = computed(() =>
  changeableCommands.map(({ name }) => {
    const [first] = keysFor(name, ownKeys.value);
    return {
      name,
      label: text(`commands.${name}`),
      caps: first === undefined ? [] : capsOf(first).map(capOf),
      isOwn: name in ownKeys.value,
    };
  }),
);

const problem = computed(() => {
  if (changing.value === null || refused.value === null || refused.value === 'unusable')
    return null;
  return problemOf(refused.value, changing.value, ownKeys.value, isMac);
});
const message = computed(() => {
  if (refused.value === 'unusable') return text('ownKeys.unusable');
  const found = problem.value;
  if (found === null) return null;
  return found.type === 'reserved'
    ? text(`ownKeys.reserved.${found.by}`)
    : text('ownKeys.taken', { command: text(`commands.${found.command}`) });
});

async function start(name: CommandName): Promise<void> {
  changing.value = name;
  refused.value = null;
  await nextTick();
  field.value?.[0]?.focus();
}

/** Gives the focus back to the button that began it. */
async function stop(): Promise<void> {
  const name = changing.value;
  changing.value = null;
  await nextTick();
  if (name === null) return;
  list.value?.querySelector<HTMLElement>(`[data-command="${name}"]`)?.focus();
}

function finish(own: OwnKeys): void {
  emit('change', own);
  void stop();
}

function onKeydown(event: KeyboardEvent, name: CommandName): void {
  // Tab leaves the field, so that nobody is caught in it.
  if (event.key === 'Tab') return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') {
    void stop();
    return;
  }
  const chord = pressedChord(event, isMac);
  if (chord === null) return;
  if (chord === 'unusable' || problemOf(chord, name, ownKeys.value, isMac) !== null) {
    refused.value = chord;
    return;
  }
  finish(withKeys(ownKeys.value, name, chord));
}

function takeOver(name: CommandName): void {
  if (refused.value === null || refused.value === 'unusable') return;
  finish(withKeys(ownKeys.value, name, refused.value));
}

function useUsual(name: CommandName): void {
  const [usual] = keysFor(name, {});
  const others = without(ownKeys.value, name);
  const { key, mod = false, shift = false, alt = false } = usual ?? { key: '' };
  finish(usual === undefined ? others : withKeys(ownKeys.value, name, { key, mod, shift, alt }));
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <UButton
      class="self-start"
      color="neutral"
      variant="outline"
      :label="text(isOpen ? 'ownKeys.close' : 'ownKeys.open')"
      :aria-expanded="isOpen"
      @click="isOpen = !isOpen"
    />
    <ul v-if="isOpen" ref="list" class="flex flex-col">
      <li
        v-for="{ name, label, caps, isOwn } in entries"
        :key="name"
        class="flex flex-col gap-2 border-t border-line py-2"
      >
        <div class="flex items-center gap-3">
          <span class="min-w-0 flex-1" :class="{ 'text-label': isOwn }">{{ label }}</span>
          <KeyCaps v-if="caps.length > 0" :keys="caps" />
          <span v-else class="text-small text-ink-soft">{{ text('ownKeys.none') }}</span>
          <UButton
            color="neutral"
            variant="ghost"
            :label="text('ownKeys.change')"
            :aria-label="text('ownKeys.changeFor', { command: label })"
            :data-command="name"
            @click="start(name)"
          />
        </div>
        <div v-if="changing === name" class="flex flex-col gap-2 rounded-md bg-sunken p-3">
          <button
            ref="field"
            type="button"
            class="min-h-11 rounded-sm border border-edge bg-raised px-3 text-start"
            @keydown="onKeydown($event, name)"
          >
            {{ text('ownKeys.press') }}
          </button>
          <p v-if="message" role="alert" class="text-small">{{ message }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="problem?.type === 'taken'"
              :label="text('ownKeys.takeOver')"
              @click="takeOver(name)"
            />
            <UButton
              v-if="caps.length > 0"
              color="neutral"
              variant="outline"
              :label="text('ownKeys.remove')"
              @click="finish({ ...ownKeys, [name]: null })"
            />
            <UButton
              v-if="isOwn"
              color="neutral"
              variant="outline"
              :label="text('ownKeys.usual')"
              @click="useUsual(name)"
            />
            <UButton color="neutral" variant="ghost" :label="text('common.cancel')" @click="stop" />
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
