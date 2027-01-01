import type { FreeColor } from '@zukumi/model';
import { expect, it } from 'vitest';
import { colorOf, mixFrom, mixOf, white } from './color-mix';

const free = (digits: string): FreeColor => `#${digits}`;

it.each(['ff0000', '00ff00', '0000ff', '3366cc', 'cc3366', '66cc33', '808080', '000000', 'ffffff'])(
  'with the colour %s taken apart and mixed again should come back to it',
  (digits) => {
    expect(colorOf(mixOf(free(digits)))).toBe(free(digits));
  },
);

it('with a colour should say its hue in degrees and the others in percent', () => {
  expect(mixOf(free('0000ff'))).toEqual({ hue: 240, saturation: 100, brightness: 100 });
  expect(colorOf(white)).toBe(free('ffffff'));
});

it('with grey or black should keep the hue the person has chosen', () => {
  const before = { hue: 210, saturation: 60, brightness: 80 };

  expect(mixFrom(free('ffffff'), before)).toEqual({ hue: 210, saturation: 0, brightness: 100 });
  expect(mixFrom(free('000000'), before)).toEqual({ ...before, brightness: 0 });
});
