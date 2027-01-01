<script setup lang="ts">
import { isDarkPaper } from '@zukumi/model';
import { cssColor } from '~/selection/free-color';
import PersonFigure from '~/people/PersonFigure.vue';
import { detailsOf, type SheetWords } from './sheet-words';

/** The sheet as it will lie on the board. Headings and lists are real ones, also for readers. */
defineProps<{ words: SheetWords }>();
</script>

<template>
  <article class="flex flex-col gap-6 rounded-md border border-line bg-raised p-5">
    <header class="flex flex-col gap-1">
      <h3 class="text-title break-words">{{ words.topic }}</h3>
      <p class="text-small text-ink-soft">{{ words.facts }}</p>
    </header>

    <section v-if="words.chosen.notes.length > 0" class="flex flex-col gap-3">
      <h4 class="text-label">{{ words.chosen.heading }}</h4>
      <ol class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <li
          v-for="{ id, text, color, votes } in words.chosen.notes"
          :key="id"
          class="flex min-h-28 min-w-0 flex-col justify-between gap-3 rounded-note p-3"
          :class="isDarkPaper(color) ? 'text-white' : 'text-note-ink'"
          :style="{ backgroundColor: cssColor(`note-${color}`) }"
        >
          <span class="break-words">{{ text }}</span>
          <span class="text-small font-semibold">{{ votes }}</span>
        </li>
      </ol>
      <p v-if="words.chosen.more" class="text-small text-ink-soft">{{ words.chosen.more }}</p>
    </section>

    <section v-if="words.steps.items.length > 0" class="flex flex-col gap-2">
      <h4 class="text-label">{{ words.steps.heading }}</h4>
      <ul class="divide-y divide-line border-y border-line">
        <li v-for="step in words.steps.items" :key="step.id" class="flex items-center gap-3 py-2">
          <span class="flex h-9 min-w-9 shrink-0 items-center justify-center">
            <PersonFigure
              v-for="(person, index) in step.people.slice(0, 3)"
              :id="person.id"
              :key="person.id"
              :name="person.name"
              :color="person.color"
              :picture="person.picture"
              :class="{ '-ms-3': index > 0 }"
              class="h-9"
            />
            <span
              v-if="step.nobody"
              aria-hidden="true"
              class="h-8 w-6 rounded-sm border border-dashed border-edge"
            />
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="font-semibold break-words">{{ step.text }}</span>
            <span class="text-small break-words text-ink-soft">{{
              detailsOf(step).join(' · ')
            }}</span>
          </span>
        </li>
      </ul>
      <p v-if="words.steps.more" class="text-small text-ink-soft">{{ words.steps.more }}</p>
    </section>

    <section v-if="words.frames.lines.length > 0" class="flex flex-col gap-2">
      <h4 class="text-label">{{ words.frames.heading }}</h4>
      <ul class="flex flex-col gap-1">
        <li v-for="{ id, line } in words.frames.lines" :key="id" class="break-words">{{ line }}</li>
      </ul>
      <p v-if="words.frames.more" class="text-small text-ink-soft">{{ words.frames.more }}</p>
    </section>

    <p v-if="words.closing" class="text-small break-words text-ink-soft">{{ words.closing }}</p>
  </article>
</template>
