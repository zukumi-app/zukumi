import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const app = join(import.meta.dirname, '..');
const panels = readdirSync(app, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.vue'))
  .flatMap((path) =>
    [...readFileSync(join(app, path), 'utf8').matchAll(/<BarPopover\b[^>]*>/g)].map(([tag]) => ({
      tag,
      path: path.replaceAll('\\', '/'),
    })),
  );

/** These hold commands, fields or several properties, so there is no single value to read out. */
const withoutOneValue = [
  'arrange/ArrangeChoice.vue',
  'connectors/ConnectorChoice.vue',
  'kinds/card/CardControls.vue',
  'kinds/card/CardControls.vue',
  'kinds/image/ImageControls.vue',
  'kinds/kanban/KanbanControls.vue',
  'kinds/lanes/LaneChoice.vue',
  'kinds/lanes/LanesControls.vue',
  'kinds/link_card/LinkCardControls.vue',
  'kinds/mindmap_node/MindmapControls.vue',
  'kinds/pad/PadControls.vue',
  'kinds/stack/StackControls.vue',
  'kinds/table/LineControls.vue',
  'notes/LabelChoice.vue',
  'notes/ReactionChoice.vue',
  // The names of these already tell what is chosen.
  'selection/FormChoice.vue',
  'selection/LanguageChoice.vue',
  'selection/TextSizeChoice.vue',
  'selection/TextStyleControls.vue',
];

it('BAR-01 AK1: with a panel of the bar that is closed should read out what is chosen in it', () => {
  const silent = panels.filter(({ tag }) => !tag.includes(':description=')).map(({ path }) => path);

  expect(silent.toSorted()).toEqual(withoutOneValue.toSorted());
});
