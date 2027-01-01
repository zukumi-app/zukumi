<script setup lang="ts">
import { isBlank, type AnyPaper, type BoardObject, type Id, type ObjectOf } from '@zukumi/model';
import { changeObjects } from '~/selection/changing-properties';
import type { ChangeByKind } from '~/selection/properties';
import FormChoice from '~/selection/FormChoice.vue';
import SignsHint from '~/selection/SignsHint.vue';
import TextForm from '~/selection/TextForm.vue';
import { hasReadSigns } from '~/selection/text-forms';
import { isPluginOn } from '~/session/plugins';
import TextBar from '~/writing/TextBar.vue';
import WritingBar from '~/writing/WritingBar.vue';
import { isOnPaper } from '~/writing/paper';
import type { BoardCore } from './core';

/** The bars for the text somebody is writing. */
const { core } = defineProps<{ core: BoardCore }>();
const { obstacles, canvasSize } = core.elements;
const { engineState } = core.state;
const { writing } = core.writing;
const { written } = core.click;
const { change } = core.undoing;

function changeColor(object: Id, color: AnyPaper): void {
  writing.beginStep();
  change([{ op: 'set', object, props: { color } }]);
}

/** For Markdown only. Whoever has begun knows the signs, or needs the room for the words. */
function asksForSigns(object: BoardObject): boolean {
  const content = object.texts['text']?.content;
  const isMarkdown = hasReadSigns(object, isPluginOn) && object.props.readAs === 'markdown';
  return isMarkdown && (content === undefined || isBlank(content));
}

/** The field stays open, with the caret where it is. */
function changeText({ id }: ObjectOf<'text'>, values: ChangeByKind['text']): void {
  // The words typed a moment ago count for its width.
  writing.beginStep();
  const object = core.desk?.session?.view.get(id);
  if (object !== undefined) change(changeObjects([object], 'text', values));
}
</script>

<template>
  <TextBar
    v-if="written && writing.format.value && engineState?.selectionBounds"
    :ref="core.wishes.textBar"
    :object="written.id"
    :format="writing.format.value"
    :bounds="engineState.selectionBounds"
    :canvas="canvasSize"
    :obstacles="obstacles"
    :is-on-paper="isOnPaper(written)"
    @run="writing.run"
    @back="writing.refocus"
  >
    <template #default="{ side }">
      <TextForm
        v-if="written.kind === 'text'"
        :side="side"
        :texts="[written]"
        is-written
        @change="changeText(written, $event)"
        @resize="changeText(written, { fontSize: $event })"
        @turn="writing.leave"
      />
      <SignsHint v-if="asksForSigns(written)" />
    </template>
  </TextBar>
  <WritingBar
    v-if="written"
    :ref="core.elements.writingBar"
    :format="writing.format.value"
    :is-on-paper="isOnPaper(written)"
    :note="written.kind === 'note' ? written : null"
    @run="writing.run"
    @back="writing.refocus"
    @next="writing.next"
    @done="writing.leave"
    @color="changeColor(written.id, $event)"
  >
    <div v-if="written.kind === 'text'" class="flex shrink-0 flex-col gap-1">
      <FormChoice :texts="[written]" @choose="changeText(written, { readAs: $event })" />
      <SignsHint v-if="asksForSigns(written)" />
    </div>
  </WritingBar>
</template>
