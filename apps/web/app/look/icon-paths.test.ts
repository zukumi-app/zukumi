import { expect, it, vi } from 'vitest';
import { computed } from 'vue';
import { pathOf } from './icon-paths';
import { icons } from './icons';
import { startIcons } from './start-icons';

it('Q-08: with an icon of the first picture should have it at once', () => {
  expect(pathOf('select')).toBe(startIcons.select);
});

it('Q-08: with another icon should show it as soon as it has loaded', async () => {
  const path = computed(() => pathOf('alignTop'));
  expect(path.value).toBe('');

  await vi.dynamicImportSettled();

  expect(path.value).toBe(icons.alignTop);
});
