<script setup lang="ts">
import AppMascot from '~/look/AppMascot.vue';

defineOptions({ name: 'PrivacyPage' });

definePageMeta({ isPublic: true, areas: ['privacy'] });

const text = useText();
const router = useRouter();
/** Each heading with its paragraphs. */
const sections = [
  [
    'storedTitle',
    [
      'stored.account',
      'stored.work',
      'stored.names',
      'stored.actions',
      'stored.log',
      'stored.objects',
      'stored.changes',
      'stored.mail',
    ],
  ],
  [
    'seenTitle',
    [
      'seen.board',
      'seen.hidden',
      'seen.changes',
      'seen.visits',
      'seen.administration',
      'seen.operator',
    ],
  ],
  ['notTitle', ['not']],
  ['localTitle', ['local.work', 'local.settings']],
  ['demoTitle', ['demo']],
] as const;

useHead({ title: () => text('privacy.title') });
</script>

<template>
  <main class="mx-auto flex max-w-[70ch] flex-col gap-6 px-6 py-12">
    <div>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('privacy.back')"
        @click="router.back()"
      />
    </div>
    <div class="flex flex-wrap items-center gap-4">
      <AppMascot pose="help" class="size-21" />
      <h1 class="min-w-0 text-display">{{ text('privacy.title') }}</h1>
    </div>
    <section v-for="[title, paragraphs] in sections" :key="title" class="flex flex-col gap-2">
      <h2 class="text-title">{{ text(`privacy.${title}`) }}</h2>
      <p v-for="paragraph in paragraphs" :key="paragraph">{{ text(`privacy.${paragraph}`) }}</p>
    </section>
  </main>
</template>
