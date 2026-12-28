<script setup lang="ts">
import type { TeamLook } from '@zukumi/model/service';
import { markSignOf } from './sign-paths';

/** What stands for a team. Its name stands next to it, so it is hidden from readers. */
const { team } = defineProps<{
  team: Pick<TeamLook, 'color' | 'sign' | 'icon'> & Partial<TeamLook>;
}>();

const logo = computed(() =>
  team.logo === undefined || team.id === undefined
    ? null
    : `/api/teams/${team.id}/logo/${team.logo}`,
);
/** The address of a picture that could not be loaded. Then the sign takes its place. */
const failed = shallowRef<string | null>(null);
const sign = computed(() => markSignOf(team));
</script>

<template>
  <span
    v-if="logo !== null && logo !== failed"
    class="mark logo size-6 shrink-0 rounded-sm"
    aria-hidden="true"
  >
    <img
      :src="logo"
      alt=""
      draggable="false"
      class="size-full object-cover"
      @error="failed = logo"
    />
  </span>
  <span
    v-else
    class="mark inline-grid size-6 shrink-0 place-items-center rounded-sm"
    :style="{ backgroundColor: `var(--zk-color-person-${team.color})` }"
    aria-hidden="true"
  >
    <svg v-if="sign.type === 'letters'" viewBox="0 0 20 20" class="size-full fill-current">
      <text x="10" y="13.6" text-anchor="middle" class="letters">{{ sign.letters }}</text>
    </svg>
    <svg
      v-else
      :viewBox="`0 0 ${sign.grid} ${sign.grid}`"
      class="size-4/5 fill-none stroke-current"
      :stroke-width="sign.grid * 0.08"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path :d="sign.path" />
    </svg>
  </span>
</template>

<style scoped>
/* Here the colour is the content. */
.mark {
  color: var(--zk-color-person-on-person);
  forced-color-adjust: none;
}

/* The same paper in both schemes, because many logos are made for a light one. */
.logo {
  display: inline-block;
  overflow: hidden;
  background: var(--zk-color-sign-paper);
  outline: 1px solid var(--zk-color-edge);
  outline-offset: -1px;
}

/* Part of the drawing, so it grows with the mark. */
.letters {
  font-size: 10px;
  font-weight: 700;
}
</style>
