<script setup lang="ts">
import { usualUnusedHours, type BoardSharing } from '@zukumi/model/service';
import {
  isWithin,
  linksInUse,
  lossOf,
  rightsWithin,
  usualChoice,
  wishFor,
  type LinkChoice,
} from './links';
import LinkTermsFields from './LinkTermsFields.vue';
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

const choice = shallowRef<LinkChoice>(usualChoice(sharing.limits, isForWorkshop));
const hasTried = shallowRef(false);
const areDaysWrong = computed(
  () => hasTried.value && !isWithin(choice.value.days, sharing.limits.days),
);
const title = useTemplateRef<HTMLElement>('title');

const links = computed(() => linksInUse(sharing));

function create(): void {
  hasTried.value = true;
  const wish = wishFor(choice.value, sharing.limits.days, Date.now());
  if (wish !== null) void state.create(wish);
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
    <div class="flex flex-wrap items-start gap-2">
      <LinkTermsFields
        v-model="choice"
        :rights="rightsWithin(sharing.limits)"
        :longest-days="sharing.limits.days"
        :is-wrong="areDaysWrong"
      />
    </div>
    <UButton
      class="self-start"
      :label="text('links.copy')"
      :aria-disabled="isCopying"
      @click="create"
    />
    <p class="text-small text-ink-soft">
      {{ text(`links.allows.${choice.right}`) }}
      {{ text('links.lapses', { count: usualUnusedHours }) }}
    </p>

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
        :limits="sharing.limits"
        :loss="lossOf(link.id, sharing)"
        :is-busy="state.isBusy(link.id)"
        :is-copying="isCopying"
        :change="(wish) => state.change(link.id, wish)"
        @replace="state.replace(link.id)"
        @revoke="state.revoke(link.id)"
      />
    </ul>
  </section>
</template>
