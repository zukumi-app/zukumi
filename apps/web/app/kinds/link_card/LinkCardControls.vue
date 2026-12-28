<script setup lang="ts">
import { limits, type ObjectOf, type Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarPopover from '~/selection/BarPopover.vue';
import { addressIn } from './address-in-text';

/** Opens the address of a link card and changes what it says. */
const { card, side } = defineProps<{ card: ObjectOf<'link_card'>; side: 'top' | 'bottom' }>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();

const title = shallowRef(card.props.title);
const address = shallowRef(card.props.url);
const url = computed(() => addressIn(address.value));

function save(close: () => void): void {
  if (url.value === null) return;
  const props = { title: title.value.trim(), url: url.value };
  if (props.title !== card.props.title || props.url !== card.props.url) {
    emit('change', [{ op: 'set', object: card.id, props }]);
  }
  close();
}

watch(
  () => card.props,
  (props) => {
    title.value = props.title;
    address.value = props.url;
  },
);
</script>

<template>
  <!-- The target must not learn where the person came from, nor reach this page. -->
  <a
    :href="card.props.url"
    target="_blank"
    rel="noopener noreferrer"
    class="flex min-h-9 items-center gap-2 rounded-sm px-2 text-small whitespace-nowrap hover:bg-hover pointer-coarse:min-h-11"
  >
    <AppIcon name="outside" />
    {{ text('link.open') }}
  </a>
  <BarPopover :side="side" :label="text('link.edit')">
    <template #button><AppIcon name="pencil" /></template>
    <template #default="{ close }">
      <form class="flex w-72 flex-col gap-3" @submit.prevent="save(close)">
        <UFormField :label="text('link.title')">
          <UInput v-model="title" :maxlength="limits.linkTitleCharacters" class="w-full" />
        </UFormField>
        <UFormField :label="text('link.address')" :error="url === null && text('link.invalid')">
          <UInput v-model="address" inputmode="url" class="w-full" />
        </UFormField>
        <div>
          <UButton type="submit" :label="text('link.save')" :disabled="url === null" />
        </div>
      </form>
    </template>
  </BarPopover>
</template>
