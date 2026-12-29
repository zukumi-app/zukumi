import { expect, it } from 'vitest';
import { computed, createApp, shallowRef } from 'vue';
import { useDirection } from './control-direction';
import { controlTextsKey, type ControlTexts } from './control-texts';

const nothing = { modal: { close: '' }, slideover: { close: '' } };
const messages = { ...nothing, selectMenu: { noData: '', noMatch: '' } };

it('SPR-06 AK3: with another language chosen should turn the controls around', () => {
  const dir = shallowRef<ControlTexts['dir']>('ltr');
  const app = createApp({});
  app.provide(
    controlTextsKey,
    computed(() => ({ name: '', code: '', dir: dir.value, messages })),
  );
  const direction = app.runWithContext(() => useDirection());
  expect(direction.value).toBe('ltr');

  dir.value = 'rtl';

  expect(direction.value).toBe('rtl');
});
