<script setup lang="ts">
import type { Id } from '@zukumi/model';
import {
  reactionEmojis,
  type NoteReactions,
  type ReactingPeople,
  type ReactionEmoji,
} from '@zukumi/model/service';
import BarButton from '~/look/BarButton.vue';
import { usePersonName } from '~/people/use-person-name';
import BarPopover from '~/selection/BarPopover.vue';
import { reactionSigns } from './reaction-signs';
import { loadReactingPeople } from './routes';

/** One reaction for a note, and who else has reacted. */
const { board, note, reactions, side } = defineProps<{
  board: Id;
  note: Id;
  reactions: NoteReactions | undefined;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ toggle: [emoji: ReactionEmoji] }>();
const text = useText();
const formats = useFormats();
const problemText = useProblemText();
const personName = usePersonName();

const people = shallowRef<ReactingPeople['people'] | null>(null);
const problem = shallowRef<unknown>(null);

/** Whatever the names belonged to has changed. */
watch([() => note, () => reactions], () => {
  people.value = null;
  problem.value = null;
});

const lines = computed(() =>
  reactionEmojis.flatMap((emoji) => {
    const names = (people.value ?? [])
      .filter((each) => each.emoji === emoji)
      .map(({ person }) => personName(person));
    if (names.length === 0) return [];
    const list = new Intl.ListFormat(formats.value).format(names);
    return [text('notes.reaction.by', { reaction: text(`notes.reaction.${emoji}`), names: list })];
  }),
);

function labelOf(emoji: ReactionEmoji): string {
  const name = text(`notes.reaction.${emoji}`);
  const count = reactions?.counts[emoji] ?? 0;
  const reaction = count === 0 ? name : text('notes.reaction.counted', { reaction: name, count });
  return reactions?.own === emoji ? text('notes.reaction.withdraw', { reaction }) : reaction;
}

async function showPeople(): Promise<void> {
  try {
    people.value = await loadReactingPeople(board, note);
  } catch (error) {
    problem.value = error;
  }
}
</script>

<template>
  <BarPopover :label="text('notes.reaction.button')" :side="side">
    <template #button>
      <span aria-hidden="true">{{ reactionSigns[reactions?.own ?? 'thumbs_up'] }}</span>
    </template>
    <div role="group" :aria-label="text('notes.reaction.button')" class="flex flex-wrap gap-1">
      <BarButton
        v-for="emoji in reactionEmojis"
        :key="emoji"
        :label="labelOf(emoji)"
        :pressed="reactions?.own === emoji"
        @click="emit('toggle', emoji)"
      >
        <span aria-hidden="true" class="flex items-center gap-1 tabular-nums">
          {{ reactionSigns[emoji] }}
          <span v-if="reactions?.counts[emoji]" class="text-small">
            {{ reactions.counts[emoji] }}
          </span>
        </span>
      </BarButton>
    </div>
    <UButton
      v-if="people === null"
      color="neutral"
      variant="ghost"
      class="-ms-2.5 self-start"
      :label="text('notes.reaction.people')"
      @click="showPeople"
    />
    <div v-else role="status" class="flex flex-col gap-1 text-small">
      <p v-for="line in lines" :key="line" class="break-words">{{ line }}</p>
      <p v-if="lines.length === 0">{{ text('notes.reaction.nobody') }}</p>
    </div>
    <p v-if="problem" role="alert" class="text-small text-danger">{{ problemText(problem) }}</p>
  </BarPopover>
</template>
