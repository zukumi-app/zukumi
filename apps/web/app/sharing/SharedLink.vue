<script setup lang="ts">
import type { BoardSharing, ShareLink, ShareLinkWish } from '@zukumi/model/service';
import { useMoment } from '~/administration/use-moment';
import LinkEditor from './LinkEditor.vue';
import type { LinkLoss } from './links';

/** One link with everything that can be done to it. Its address is not known any more. */
const { link, limits, loss, isBusy, isCopying, change } = defineProps<{
  link: ShareLink;
  limits: BoardSharing['limits'];
  /** For how many people revoking it changes something. */
  loss: LinkLoss;
  isBusy: boolean;
  /** Replacing copies the new address. */
  isCopying: boolean;
  /** Answers whether it worked. */
  change: (wish: ShareLinkWish) => Promise<boolean>;
}>();
const emit = defineEmits<{ replace: []; revoke: [] }>();
const text = useText();
const moment = useMoment();
const id = useId();

const isAsking = shallowRef(false);
const isEditing = shallowRef(false);
const cancel = useTemplateRef<{ $el: HTMLElement }>('cancel');
const revoke = useTemplateRef<{ $el: HTMLElement }>('revoke');
const edit = useTemplateRef<{ $el: HTMLElement }>('edit');

const expiry = computed(() => {
  const { viewOnlyFrom, expiresAt } = link;
  const end = moment(expiresAt);
  return viewOnlyFrom !== null && Date.parse(viewOnlyFrom) > Date.now()
    ? text('links.untilThenView', { date: moment(viewOnlyFrom), end })
    : text('links.until', { date: end });
});
const usage = computed(() => {
  const { usedBy, unusedUntil, state } = link;
  if (usedBy > 0) return text('links.used', { count: usedBy });
  return unusedUntil === null || state !== 'active'
    ? text('links.unused')
    : text('links.unusedUntil', { date: moment(unusedUntil) });
});

const consequences = computed(() => {
  const { everything, some } = loss;
  if (everything + some === 0) return text('links.revokeUnused');
  return [
    ...(everything === 0 ? [] : [text('links.revokeUsed', { count: everything })]),
    ...(some === 0 ? [] : [text('links.revokeLowered', { count: some })]),
  ].join(' ');
});

async function closeEditor(): Promise<void> {
  isEditing.value = false;
  await nextTick();
  edit.value?.$el.focus();
}

/** What was typed stays if the server refuses it. */
async function save(wish: ShareLinkWish): Promise<void> {
  if (await change(wish)) await closeEditor();
}

// Revoking cannot be undone, so it takes a second step.
async function ask(): Promise<void> {
  isAsking.value = true;
  await nextTick();
  cancel.value?.$el.focus();
}

async function keep(): Promise<void> {
  isAsking.value = false;
  await nextTick();
  revoke.value?.$el.focus();
}
</script>

<template>
  <li class="flex flex-col gap-2 py-3">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div :id="id" class="min-w-52 flex-1">
        <p>{{ text(`share.rights.${link.right}`) }}</p>
        <p class="text-small text-ink-soft">{{ expiry }}</p>
        <p class="text-small text-ink-soft">{{ usage }}</p>
        <p v-if="link.createdBy.label === 'former_member'" class="text-small text-ink-soft">
          {{ text('links.byFormerMember') }}
        </p>
        <p v-if="link.state === 'replaced'" class="text-small text-ink-soft">
          {{ text('links.replaced') }}
        </p>
      </div>
      <div v-if="!isAsking && !isEditing" class="-ms-3 flex flex-wrap">
        <UButton
          ref="edit"
          color="neutral"
          variant="ghost"
          :label="text('links.edit')"
          :aria-describedby="id"
          :aria-disabled="isBusy"
          @click="isEditing = true"
        />
        <UButton
          v-if="link.state === 'active'"
          color="neutral"
          variant="ghost"
          :label="text('links.replace')"
          :aria-describedby="id"
          :aria-disabled="isBusy || isCopying"
          @click="emit('replace')"
        />
        <UButton
          ref="revoke"
          color="neutral"
          variant="ghost"
          :label="text('links.revoke')"
          :aria-describedby="id"
          :aria-disabled="isBusy"
          @click="ask"
        />
      </div>
    </div>
    <LinkEditor
      v-if="isEditing"
      :link="link"
      :limits="limits"
      :is-busy="isBusy"
      @save="save"
      @cancel="closeEditor"
    />
    <div v-if="isAsking" role="group" :aria-labelledby="`${id}-ask`" class="flex flex-col gap-2">
      <p :id="`${id}-ask`">{{ consequences }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          ref="cancel"
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="keep"
        />
        <UButton
          color="error"
          :label="text('links.revokeNow')"
          :aria-disabled="isBusy"
          @click="emit('revoke')"
        />
      </div>
    </div>
  </li>
</template>
