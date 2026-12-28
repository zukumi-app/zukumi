<script setup lang="ts">
import type { BoardSharing, LinkRight } from '@zukumi/model/service';
import { choicesWithin, expiryAfter, linksInUse, peopleOf } from './links';
import SharedLink from './SharedLink.vue';
import type { SharingState } from './use-board-sharing';

const { state, sharing, isForWorkshop } = defineProps<{
  state: SharingState;
  sharing: BoardSharing;
  /** Something is planned or going on in which guests take part. */
  isForWorkshop?: boolean;
}>();
const text = useText();
const problemText = useProblemText();
const { fresh, removed, problem, isCopying } = state;

const choices = computed(() => choicesWithin(sharing.limits, isForWorkshop));
const right = shallowRef<LinkRight>(choices.value.usual.right);
const days = shallowRef(choices.value.usual.days);
const title = useTemplateRef<HTMLElement>('title');

const rightItems = computed(() =>
  choices.value.rights.map((value) => ({ value, label: text(`share.rights.${value}`) })),
);
const dayItems = computed(() =>
  choices.value.days.map((value) => ({ value, label: text('links.days', { count: value }) })),
);
const links = computed(() => linksInUse(sharing));

function create(): void {
  void state.create({ right: right.value, expiresAt: expiryAfter(days.value, Date.now()) });
}

/**
 * What is taken away disappears together with the button that did it. Without a new place for the
 * focus the dialog would no longer react to keys.
 */
watch(
  () => [sharing, removed.value],
  () => {
    if (document.activeElement === document.body) title.value?.focus();
  },
  { flush: 'post' },
);

function selectAll({ target }: FocusEvent): void {
  if (target instanceof HTMLInputElement) target.select();
}
</script>

<template>
  <section class="flex flex-col gap-3 border-b border-line pb-6">
    <h3 ref="title" tabindex="-1" class="text-label">{{ text('links.title') }}</h3>
    <div class="flex flex-wrap items-end gap-2">
      <UFormField :label="text('links.right')" class="min-w-36 flex-1">
        <USelect v-model="right" :items="rightItems" class="w-full" />
      </UFormField>
      <UFormField :label="text('links.validFor')" class="min-w-28 flex-1">
        <USelect v-model="days" :items="dayItems" class="w-full" />
      </UFormField>
      <UButton :label="text('links.copy')" :aria-disabled="isCopying" @click="create" />
    </div>
    <p class="text-small text-ink-soft">{{ text(`links.allows.${right}`) }}</p>

    <p v-if="problem" role="alert">{{ problemText(problem) }}</p>
    <p role="status" class="empty:sr-only">
      {{ fresh ? text(fresh.isCopied ? 'links.copied' : 'links.notCopied') : '' }}
    </p>
    <UFormField v-if="fresh" :label="text('links.created')" :help="text('links.once')">
      <UInput :model-value="fresh.address" readonly class="w-full" @focus="selectAll" />
    </UFormField>

    <ul v-if="links.length > 0" :aria-label="text('links.list')" class="divide-y divide-line">
      <SharedLink
        v-for="link in links"
        :key="link.id"
        :link="link"
        :people="peopleOf(link.id, sharing)"
        :is-busy="state.isBusy(link.id)"
        :is-copying="isCopying"
        @replace="state.replace(link.id)"
        @revoke="state.revoke(link.id)"
      />
    </ul>
  </section>
</template>
