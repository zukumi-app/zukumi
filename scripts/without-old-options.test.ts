import { expect, it } from 'vitest';
import { withoutOldOptions } from '../apps/web/build/without-old-options.ts';

it('with an option the bundler has given up should take it out and keep the others', () => {
  const css = { devSourcemap: false, transformer: 'postcss' };

  withoutOldOptions().config({ css });

  expect(css).toEqual({ transformer: 'postcss' });
});
