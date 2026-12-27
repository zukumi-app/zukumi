import { expect, it, vi } from 'vitest';
import { pluralRules } from './plural-forms';

it('SPR-01 AK5: with the app started should choose the plural by the rules of each language', async () => {
  vi.stubGlobal('defineI18nConfig', (load: () => unknown) => load());

  const { default: config } = await import('./i18n.config');

  expect(config).toEqual({ pluralRules });
});
