<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';

/** A small square of paper in one colour. The chosen one has a tick. */
const {
  color = '',
  icon = 'check',
  isChosen,
  isUsual,
} = defineProps<{
  /** For the style, without one there is none. */
  color?: string;
  /** Stands on the colour instead of the tick. */
  icon?: 'add' | 'check';
  isChosen: boolean;
  /** Has a dot for as long as another one is chosen. */
  isUsual?: boolean;
}>();
</script>

<template>
  <button type="button" class="swatch grid shrink-0 place-items-center">
    <span
      class="paper grid place-items-center rounded-note"
      :class="{ chosen: isChosen }"
      :style="{ backgroundColor: color }"
    >
      <AppIcon
        v-if="isChosen || icon === 'add'"
        :name="icon"
        class="sign"
        :class="{ 'on-color': color !== '' }"
      />
      <span v-else-if="isUsual" class="usual on-color" />
    </span>
  </button>
</template>

<style scoped>
/* The target is larger than the paper, so that neighbours keep apart. */
.swatch {
  block-size: 24px;
  inline-size: 24px;
}

.paper {
  block-size: 20px;
  border: 1px solid var(--zk-color-edge);
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 20px;
}

.chosen {
  outline: 2px solid var(--zk-color-ink);
}

/* Readable on every colour, light or dark. */
.on-color {
  border-radius: var(--zk-rounded-full);
  background: var(--zk-color-raised);
  color: var(--zk-color-ink);
}

.usual {
  block-size: 6px;
  border: 1px solid var(--zk-color-ink);
  inline-size: 6px;
}

.sign {
  flex-shrink: 0;
  scale: 0.7;
}

@media (pointer: coarse) {
  .swatch {
    block-size: 44px;
    inline-size: 44px;
  }

  .paper {
    block-size: 38px;
    inline-size: 38px;
  }
}
</style>
