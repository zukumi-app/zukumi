<script setup lang="ts">
import SignSheet from './SignSheet.vue';
</script>

<!-- Reads a book. Only decoration, so nobody hears of it. -->
<template>
  <svg viewBox="41.5 12.5 160 160" class="size-32 shrink-0" data-part="mascot" aria-hidden="true">
    <g transform="translate(56 2) scale(2)">
      <g transform="rotate(-2 32 32)">
        <SignSheet />
        <circle cx="19.5" cy="39" r="7.6" class="fill-sign-paper" />
        <circle cx="19.5" cy="42.2" r="3.9" class="fill-note-ink" />
        <path d="M12.92 34.44A8.1 8.1 0 0 1 26.08 34.44Z" class="fill-line-petrol" />
        <circle cx="42" cy="39" r="7.6" class="fill-sign-paper" />
        <circle cx="42" cy="42.2" r="3.9" class="fill-note-ink" />
        <path d="M35.42 34.44A8.1 8.1 0 0 1 48.58 34.44Z" class="fill-line-petrol" />
      </g>
    </g>
    <path
      d="M42 108.55Q42 104 46.51 104.58L120 114L193.49 104.58Q198 104 198 108.55L198 156.57Q198 160 194.61 160.52L120 172L45.39 160.52Q42 160 42 156.57Z"
      class="fill-line-brick"
    />
    <path
      d="M49 103.16Q49 100 52.16 100.17L101.57 102.77Q106 103 109.49 105.74L120 114L120 165L108.78 158.59Q106 157 102.81 156.78L51.79 153.2Q49 153 49 150.2Z"
      class="fill-sign-paper"
    />
    <path
      d="M191 103.16Q191 100 187.84 100.17L138.43 102.77Q134 103 130.51 105.74L120 114L120 165L131.22 158.59Q134 157 137.19 156.78L188.21 153.2Q191 153 191 150.2Z"
      class="fill-sign-paper"
    />
    <path
      d="M120 114V165"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="fill-none stroke-note-meta"
    />
    <path
      d="M60 114L104 118M60 126L104 130M60 138L88 141M136 118L180 114M136 130L180 126M136 142L164 139"
      stroke-width="3.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="fill-none stroke-note-meta"
    />
  </svg>
</template>
