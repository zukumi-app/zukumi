<script setup lang="ts">
import SignSheet from './SignSheet.vue';
</script>

<!-- Searches with a magnifying glass. Only decoration, so nobody hears of it. -->
<template>
  <svg viewBox="45.5 29.6 140 125" class="h-25 w-28 shrink-0" data-part="mascot" aria-hidden="true">
    <g transform="translate(38 18) scale(2.1)">
      <g transform="rotate(-4 32 32)">
        <SignSheet />
        <circle cx="18.5" cy="39" r="7.6" class="fill-sign-paper" />
        <circle cx="15.9" cy="41.6" r="3.9" class="fill-note-ink" />
      </g>
      <path
        d="M53 49L66 62"
        stroke-width="6"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="fill-none stroke-line-brick"
      />
      <circle cx="43.5" cy="38.5" r="13.6" class="fill-note-ink" />
      <circle cx="43.5" cy="38.5" r="10.9" class="fill-sign-paper" />
      <circle cx="40.2" cy="41.6" r="5.4" class="fill-note-ink" />
    </g>
  </svg>
</template>
