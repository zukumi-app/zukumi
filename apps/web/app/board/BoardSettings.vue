<script setup lang="ts">
import type { Language } from '@zukumi/model';
import type { BoardDetails, BoardPatch } from '@zukumi/model/service';
import { languages } from '~~/i18n/languages';
import DialogFrame from '~/look/DialogFrame.vue';
import RecordingSwitch from './RecordingSwitch.vue';

/** What applies to everybody on the board. Changes take effect at once. */
const { board, mayChange } = defineProps<{
  board: BoardDetails;
  /** Everybody else can read it. */
  mayChange: boolean;
}>();
const emit = defineEmits<{
  change: [patch: BoardPatch];
  /** Only the canvas knows the present view. */
  start: [what: 'set' | 'remove'];
  close: [];
}>();
const text = useText();

const displays = computed(() =>
  (['never', 'on_hover', 'always'] as const).map((value) => ({
    value,
    label: text(`authors.${value}`),
    // Whoever switches the names off must not believe that they are gone.
    ...(value === 'never' && { description: text('authors.stored') }),
  })),
);
const languageItems: { value: Language; label: string }[] = languages.map(({ code, name }) => ({
  value: code,
  label: name,
}));
const exporters = computed(() =>
  (['view', 'edit'] as const).map((value) => ({
    value,
    label: text(`exporting.right.${value}`),
  })),
);

const startState = computed(() =>
  text(board.startView === null ? 'boards.settings.start.unset' : 'boards.settings.start.set'),
);
const readable = computed(() => [
  [
    text('boards.settings.assigning.label'),
    text(board.allowsAssigning ? 'boards.settings.on' : 'boards.settings.off'),
  ],
  [
    text('boards.settings.recording.label'),
    text(board.recordsChanges ? 'boards.settings.on' : 'boards.settings.off'),
  ],
  [text('authors.label'), text(`authors.${board.authorDisplay}`)],
  [
    text('board.language'),
    languages.find(({ code }) => code === board.language)?.name ?? board.language,
  ],
  [text('exporting.right.label'), text(`exporting.right.${board.exportRight}`)],
  [text('boards.settings.start.label'), startState.value],
]);
</script>

<template>
  <DialogFrame
    :title="text('boards.settings.title')"
    :description="text(mayChange ? 'boards.settings.forAll' : 'boards.settings.readOnly')"
    @close="emit('close')"
  >
    <dl v-if="!mayChange" class="flex flex-col gap-4">
      <div v-for="[name, value] in readable" :key="name">
        <dt class="text-small text-ink-soft">{{ name }}</dt>
        <dd class="break-words">{{ value }}</dd>
      </div>
    </dl>
    <div v-else class="flex flex-col gap-6">
      <USwitch
        :model-value="board.allowsAssigning"
        :label="text('boards.settings.assigning.label')"
        :description="text('boards.settings.assigning.hint')"
        @update:model-value="emit('change', { allowsAssigning: $event })"
      />
      <RecordingSwitch
        :is-on="board.recordsChanges"
        @change="emit('change', { recordsChanges: $event })"
      />
      <div class="flex flex-col gap-2">
        <URadioGroup
          :model-value="board.authorDisplay"
          :legend="text('authors.label')"
          :items="displays"
          :ui="{ description: 'text-small [color:var(--ui-text-muted)]' }"
          @update:model-value="emit('change', { authorDisplay: $event })"
        />
        <p v-if="board.authorDisplay === 'never'" class="text-small text-ink-soft">
          {{ text('authors.anonymous') }}
        </p>
      </div>
      <UFormField :label="text('board.language')" :description="text('board.languageHint')">
        <USelect
          :model-value="board.language"
          :items="languageItems"
          class="w-full"
          @update:model-value="emit('change', { language: $event })"
        />
      </UFormField>
      <UFormField
        :label="text('exporting.right.label')"
        :description="text('exporting.right.hint')"
      >
        <USelect
          :model-value="board.exportRight"
          :items="exporters"
          class="w-full"
          @update:model-value="emit('change', { exportRight: $event })"
        />
      </UFormField>
      <div role="group" aria-labelledby="board-start-view" class="flex flex-col gap-2">
        <h3 id="board-start-view" class="text-label">
          {{ text('boards.settings.start.label') }}
        </h3>
        <p role="status" class="text-small text-ink-soft">{{ startState }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :label="text('zoom.setStart')"
            @click="emit('start', 'set')"
          />
          <UButton
            v-if="board.startView"
            color="neutral"
            variant="outline"
            :label="text('zoom.removeStart')"
            @click="emit('start', 'remove')"
          />
        </div>
      </div>
    </div>
  </DialogFrame>
</template>
