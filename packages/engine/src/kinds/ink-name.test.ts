import { inkColors, paperColors } from '@zukumi/model';
import { expect, it } from 'vitest';
import { createPalette, lastingColor } from '../render/palette.ts';
import { mixed } from '../test-support.ts';
import { inkName, inkOn, inkWithin } from './ink-name.ts';

const themes = ['light', 'dark'] as const;

it('should keep the inks of the design on its papers', () => {
  for (const paper of paperColors) {
    expect(inkOn(paper)).toBe('note-ink');
    expect(inkOn(paper, 'meta')).toBe('note-meta');
    expect(inkOn(paper, 'blue')).toBe('note-text-blue');
  }
});

it('should write bright on dark mixed paper and dark on bright one', () => {
  expect(inkOn(mixed('101010'))).toBe('note-bright-ink');
  expect(inkOn(mixed('101010'), 'blue')).toBe('note-bright-blue');
  expect(inkOn(mixed('fff6c0'))).toBe('note-ink');
});

it('should keep single characters on the ground of their text', () => {
  expect(inkWithin(inkOn(mixed('101010'), 'brick'), 'ink')).toBe('note-bright-ink');
  expect(inkWithin(inkOn(mixed('101010'), mixed('ff0000')), 'blue')).toBe('note-bright-blue');
  expect(inkWithin(inkOn('straw', mixed('ff0000')), 'ink')).toBe('note-ink');
  expect(inkWithin(inkName(mixed('ff0000')), 'blue')).toBe('line-blue');
});

it.each(themes)('should show a mixed colour as it is in the %s scheme', (theme) => {
  const { css, packed } = createPalette(theme);
  const names = [
    inkName(mixed('1a2b3c')),
    inkOn('straw', mixed('1a2b3c')),
    inkOn(mixed('000000'), mixed('1a2b3c')),
    `note-${mixed('1a2b3c')}`,
    `marker-${mixed('1a2b3c')}`,
  ] as const;
  for (const name of names) {
    expect(css(name)).toBe(mixed('1a2b3c'));
    expect(lastingColor(name)).toBe(mixed('1a2b3c'));
    expect(packed(name)).toBe(0xff3c2b1a);
  }
  expect(css(`note-back-${mixed('ffffff')}`)).not.toBe(mixed('ffffff'));
});

it('should know every ink on every ground', () => {
  for (const theme of themes) {
    const { packed } = createPalette(theme);
    for (const ink of ['meta', ...inkColors] as const) {
      expect(() => packed(inkOn(mixed('000000'), ink))).not.toThrow();
      expect(() => packed(inkOn('straw', ink))).not.toThrow();
    }
  }
  expect(lastingColor('note-ink')).toBeNull();
  expect(lastingColor('note-bright-ink')).toBe(createPalette('light').css('note-bright-ink'));
});
