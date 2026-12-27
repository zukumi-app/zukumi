<script setup lang="ts">
/** Both ways have consequences for everybody, so the switch asks before it moves. */
const { isOn } = defineProps<{ isOn: boolean }>();
const emit = defineEmits<{ change: [isOn: boolean] }>();
const text = useText();
const isAsking = shallowRef(false);
const question = useTemplateRef<HTMLElement>('question');

async function ask(): Promise<void> {
  isAsking.value = true;
  await nextTick();
  question.value?.focus();
}

function answer(isAgreed: boolean): void {
  isAsking.value = false;
  if (isAgreed) emit('change', !isOn);
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <USwitch
      :model-value="isOn"
      :label="text('boards.settings.recording.label')"
      :description="text('boards.settings.recording.hint')"
      @update:model-value="ask"
    />
    <div
      v-if="isAsking"
      ref="question"
      role="group"
      tabindex="-1"
      aria-labelledby="recording-question"
      class="flex flex-col gap-3 rounded-md bg-sunken p-4 outline-none"
    >
      <p id="recording-question">
        {{ text(isOn ? 'boards.settings.recording.askOff' : 'boards.settings.recording.askOn') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          :label="text(isOn ? 'boards.settings.recording.off' : 'boards.settings.recording.on')"
          @click="answer(true)"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="text('common.cancel')"
          @click="answer(false)"
        />
      </div>
    </div>
  </div>
</template>
