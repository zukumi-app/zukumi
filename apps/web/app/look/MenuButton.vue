<script setup lang="ts">
import { useLaterParts } from '~/loading/use-later-parts';
import type { DropdownMenuItem } from '@nuxt/ui';

const {
  items,
  side = 'bottom',
  align = 'center',
} = defineProps<{
  items: DropdownMenuItem[][];
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
}>();
/** A button with a menu, which only loads when somebody wants it. */
defineOptions({ inheritAttrs: false });
/** All others go to the menu. */
const slots = defineSlots<{
  default?: () => unknown;
  [name: string]: (() => unknown) | undefined;
}>();
const inMenu = computed(() => Object.keys(slots).filter((name) => name !== 'default'));

const { rarePart } = useLaterParts();
const AnchoredMenu = rarePart(() => import('./AnchoredMenu.vue'));
const isOpen = shallowRef(false);
const opener = useTemplateRef<HTMLElement>('opener');
</script>

<template>
  <button
    ref="opener"
    type="button"
    v-bind="$attrs"
    aria-haspopup="menu"
    :aria-expanded="isOpen"
    @click="isOpen = !$event.defaultPrevented && !isOpen"
  >
    <slot />
  </button>
  <AnchoredMenu
    v-if="isOpen && opener"
    :at="opener"
    :items="items"
    :side="side"
    :align="align"
    @close="isOpen = false"
  >
    <template v-for="name in inMenu" #[name] :key="name"><slot :name="name" /></template>
  </AnchoredMenu>
</template>
