<script setup lang="ts">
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
  />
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
    @color="change([{ op: 'set', object: written.id, props: { color: $event } }])"
  />
</template>
