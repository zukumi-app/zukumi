<script setup lang="ts">
import type { ExportPurpose, Format, Part } from './choices';
import { MOST_SHEETS } from './use-printing';

/** What people should know about the drawing before they save or print it. */
defineProps<{
  purpose: ExportPurpose;
  format: Format;
  part: Part;
  drawings: number;
  sheets: number;
  hasFrames: boolean;
  /** Height of the smallest text in points. Null if it is easy to read. */
  smallText: string | null;
  /** Pictures that could not be loaded. */
  missing: number;
}>();

const text = useText();
</script>

<template>
  <div class="text-small">
    <template v-if="purpose === 'print'">
      <p v-if="sheets > 0" role="status" class="text-ink-soft">
        {{ text('exporting.print.pages', { count: sheets }) }}
        {{ sheets > 1 ? text('exporting.firstPage') : '' }}
      </p>
      <p v-if="sheets > MOST_SHEETS" role="alert">
        {{ text('exporting.print.tooMany', { most: MOST_SHEETS }) }}
      </p>
      <p v-if="smallText !== null" role="status">
        {{ text('exporting.print.small', { points: smallText }) }}
      </p>
    </template>
    <template v-else>
      <p v-if="drawings > 1" class="text-ink-soft">
        {{ text(format === 'pdf' ? 'exporting.firstPage' : 'exporting.firstFile') }}
      </p>
      <p v-if="smallText !== null" role="status">
        {{ text('exporting.small', { points: smallText }) }}
        <template v-if="part === 'board'">
          {{ text(hasFrames ? 'exporting.smallFrames' : 'exporting.smallNoFrames') }}
        </template>
      </p>
    </template>
    <p v-if="missing > 0" role="status">{{ text('exporting.missing', { count: missing }) }}</p>
  </div>
</template>
