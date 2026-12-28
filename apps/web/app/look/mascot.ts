import type { Component } from 'vue';
import type { PartOfDay } from '~/format/time';
import PoseOffline from './poses/PoseOffline.vue';

/** What the mascot does. Each pose has a drawing of its own. */
export type Pose = PartOfDay | 'trash' | 'search' | 'help' | 'empty' | 'offline';

export const drawings: Readonly<Record<Pose, Component>> = {
  morning: defineAsyncComponent(() => import('./poses/PoseMorning.vue')),
  day: defineAsyncComponent(() => import('./poses/PoseDay.vue')),
  evening: defineAsyncComponent(() => import('./poses/PoseEvening.vue')),
  night: defineAsyncComponent(() => import('./poses/PoseNight.vue')),
  trash: defineAsyncComponent(() => import('./poses/PoseTrash.vue')),
  search: defineAsyncComponent(() => import('./poses/PoseSearch.vue')),
  help: defineAsyncComponent(() => import('./poses/PoseHelp.vue')),
  empty: defineAsyncComponent(() => import('./poses/PoseEmpty.vue')),
  // Without a connection it is too late to load it.
  offline: PoseOffline,
};
