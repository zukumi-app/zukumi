<script setup lang="ts">
import { pairsOf } from '@zukumi/model';
import { commands, type CommandName } from '~/commands';
import { commandGroups } from '~/commands/command';
import { isTyped } from '~/commands/key-chord';
import { capsOf } from '~/commands/shown-chord';
import { keysFor } from '~/commands/own-keys';
import KeyCaps from '~/look/KeyCaps.vue';
import { ownKeys } from '~/session/session';
import { lookKeys } from '~/writing/written-keys';

const { singleKeys, without = [] } = defineProps<{
  singleKeys: boolean;
  /** What does nothing where the list is shown. */
  without?: readonly CommandName[];
}>();
const text = useText();

const groups = computed(() =>
  commandGroups.map((group) => ({
    group,
    entries: commands
      .filter(({ group: own, name }) => own === group && !without.includes(name))
      .map(({ name }) => ({ name, keys: keysFor(name, ownKeys.value) }))
      .filter(({ keys }) => keys.length > 0),
  })),
);
/** Fixed, because they only apply while writing. */
const textKeys = pairsOf(lookKeys);
const { capOf } = useKeyNames();
const arrows = ['←', '↑', '→', '↓'].map((value) => ({ value }));
const roomKey = 'R';
/** Held during a drag. */
const dragKeys = { otherWay: 'Shift', straight: 'Shift', exact: 'Mod' } as const;
</script>

<template>
  <div>
    <p v-if="!singleKeys" class="mb-4 text-small">{{ text('shortcuts.singleOff') }}</p>
    <div class="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
      <section v-for="{ group, entries } in groups" :key="group">
        <h2 class="mb-2 text-label">{{ text(`shortcuts.section.${group}`) }}</h2>
        <dl class="flex flex-col gap-1.5">
          <div
            v-for="entry in entries"
            :key="entry.name"
            class="flex items-baseline justify-between gap-4"
            :class="{ 'text-ink-soft': entry.keys.some(isTyped) && !singleKeys }"
          >
            <dt class="min-w-0 break-words">{{ text(`commands.${entry.name}`) }}</dt>
            <dd class="flex flex-wrap items-center justify-end gap-1.5">
              <template v-for="(chord, index) in entry.keys" :key="index">
                <span v-if="index > 0" class="text-small text-ink-soft">
                  {{ text('shortcuts.or') }}
                </span>
                <KeyCaps :keys="capsOf(chord).map(capOf)" />
              </template>
            </dd>
          </div>
          <div
            v-if="group === 'edit'"
            class="flex items-baseline justify-between gap-4"
            :class="{ 'text-ink-soft': !singleKeys }"
          >
            <dt class="min-w-0 break-words">{{ text('shortcuts.room') }}</dt>
            <dd>
              <KeyCaps :keys="[{ value: roomKey }]" />
            </dd>
          </div>
          <template v-if="group === 'edit'">
            <div
              v-for="(key, name) in dragKeys"
              :key="name"
              class="flex items-baseline justify-between gap-4"
            >
              <dt class="min-w-0 break-words">{{ text(`shortcuts.${name}`) }}</dt>
              <dd>
                <KeyCaps :keys="[capOf(key)]" />
              </dd>
            </div>
          </template>
          <template v-if="group === 'navigation'">
            <div class="flex items-baseline justify-between gap-4">
              <dt class="min-w-0 break-words">{{ text('shortcuts.arrows') }}</dt>
              <dd><KeyCaps :keys="arrows" /></dd>
            </div>
            <div class="flex items-baseline justify-between gap-4">
              <dt class="min-w-0 break-words">{{ text('shortcuts.topics') }}</dt>
              <dd><KeyCaps :keys="arrows" /></dd>
            </div>
            <div class="flex items-baseline justify-between gap-4">
              <dt class="min-w-0 break-words">{{ text('shortcuts.space') }}</dt>
              <dd>
                <KeyCaps :keys="[capOf('Space')]" />
              </dd>
            </div>
          </template>
        </dl>
      </section>
      <section>
        <h2 class="mb-2 text-label">{{ text('shortcuts.section.text') }}</h2>
        <dl class="flex flex-col gap-1.5">
          <div
            v-for="[name, keys] in textKeys"
            :key="name"
            class="flex items-baseline justify-between gap-4"
          >
            <dt class="min-w-0 break-words">{{ text(`formatting.${name}`) }}</dt>
            <dd>
              <KeyCaps :keys="keys.map(capOf)" />
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>
