<script setup lang="ts">
import { tellSignedIn } from '~/session/signed-in-beside';

definePageMeta({ isPublic: true, areas: ['signIn'] });

const text = useText();
useHead({ title: () => text('ended.signedInTitle') });

// The board waits in the window that opened this one.
onMounted(() => {
  tellSignedIn();
  globalThis.close();
});
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-2 p-6">
    <h1 class="text-display">{{ text('ended.signedInTitle') }}</h1>
    <p class="text-ink-soft">{{ text('ended.signedInHint') }}</p>
  </main>
</template>
