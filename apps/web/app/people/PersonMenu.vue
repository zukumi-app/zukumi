<script setup lang="ts">
import { useLaterParts } from '~/loading/use-later-parts';
import { isLinkGuest } from '~/joining/link-guest';
import { openNotifications, unreadNotifications } from '~/notifications/unread';
import { currentMe } from '~/session/session';
import { openMySpace } from '~/settings/my-space';
import PersonFigure from './PersonFigure.vue';
import { usePersonName } from './use-person-name';

// The button takes what the page says about its place, the panel stands elsewhere.
defineOptions({ inheritAttrs: false });

const withTexts = useAreaLoader();
const { rarePart } = useLaterParts();
const PersonPopover = rarePart(withTexts(['account'], () => import('./PersonPopover.vue')));

const text = useText();
const personName = usePersonName();
const isOpen = shallowRef(false);
const opener = useTemplateRef<HTMLElement>('opener');

/** Lies above every page. The panel has already returned the focus. */
function leaveFor(open: () => void): void {
  isOpen.value = false;
  open();
}
</script>

<template>
  <template v-if="currentMe">
    <button
      ref="opener"
      type="button"
      v-bind="$attrs"
      class="relative shrink-0 rounded-full"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      :aria-labelledby="
        unreadNotifications > 0 ? 'person-menu-name unread-notifications' : 'person-menu-name'
      "
      @click="isOpen = !isOpen"
    >
      <span id="person-menu-name" class="sr-only">
        {{
          text(isLinkGuest ? 'menu.openAsGuest' : 'menu.open', {
            name: personName(currentMe.person),
          })
        }}
      </span>
      <!-- The figure stands on the edge. A photo is round as well and fills the circle. -->
      <span
        class="grid size-10 place-items-center overflow-hidden rounded-full bg-raised pointer-coarse:size-11"
      >
        <PersonFigure
          :id="currentMe.person.id"
          :color="currentMe.person.color"
          :picture="currentMe.person.picture"
          class="mt-1.5 h-9 data-photo:-my-2 data-photo:h-auto data-photo:w-full"
        />
      </span>
      <span
        v-if="unreadNotifications > 0"
        class="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-tiny text-on-signal tabular-nums"
      >
        <span aria-hidden="true">{{ unreadNotifications }}</span>
      </span>
    </button>
    <!-- Outside of the button, whose name has to be all that it shows. -->
    <span v-if="unreadNotifications > 0" id="unread-notifications" hidden>
      {{ text('menu.unread', { count: unreadNotifications }) }}
    </span>
    <PersonPopover
      v-if="isOpen && opener"
      :at="opener"
      @settings="leaveFor(openMySpace)"
      @notifications="leaveFor(openNotifications)"
      @close="isOpen = false"
    />
  </template>
</template>
