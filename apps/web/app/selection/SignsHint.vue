<script setup lang="ts">
/** Which signs lead to which look, for whoever begins a text that is read. */
const text = useText();
</script>

<template>
  <p class="flex shrink-0 gap-3 px-1 text-small whitespace-nowrap text-ink-soft">
    <bdi># {{ text('text.signs.heading') }}</bdi>
    <bdi>- {{ text('text.signs.item') }}</bdi>
    <bdi>**{{ text('text.signs.bold') }}**</bdi>
  </p>
</template>
