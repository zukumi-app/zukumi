import { afterEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { useControlTexts } from './control-texts';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('SPR-01: with another language chosen should change the words of the controls as well', () => {
  const locale = shallowRef('en');
  vi.stubGlobal('useI18n', () => ({ locale }));
  vi.stubGlobal('useText', () => (key: string) => `${locale.value} ${key}`);
  const texts = useControlTexts();
  expect(texts.value.messages.slideover.close).toBe('en common.close');

  locale.value = 'de';

  expect(texts.value.code).toBe('de');
  expect(texts.value.messages.slideover.close).toBe('de common.close');
  expect(texts.value.messages.selectMenu.noMatch).toBe('de common.nothing');
});
