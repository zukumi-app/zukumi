import { expect, it } from 'vitest';
import { colorInBar } from './color-in-bar';

const plain = {
  ...{ switches: [], color: null, share: null, link: null, list: null },
  ...{ direction: null, asksForDirection: false },
};
const marked = { x: 0, y: 0, width: 10, height: 10 };

it('with nothing marked in an object that keeps a colour should show and change that one', () => {
  const all = colorInBar({ look: plain, ink: 'blue', marked: null });

  expect(all.shown).toBe('blue');
  expect(all.commandFor('ink')).toEqual({ type: 'ink', color: 'ink' });
});

it('with words marked should change only these, back to the colour of their object, too', () => {
  const some = colorInBar({ look: plain, ink: 'blue', marked });

  expect(some.shown).toBe('blue');
  expect(some.commandFor('brick')).toEqual({ type: 'color', color: 'brick' });
  expect(some.commandFor('ink')).toEqual({ type: 'color', color: 'ink' });
  expect(some.commandFor('blue')).toEqual({ type: 'color', color: null });
});

it('with an object that keeps none should give all words the colour', () => {
  const all = colorInBar({ look: plain, ink: null, marked: null });

  expect(all.shown).toBe('ink');
  expect(all.commandFor('blue')).toEqual({ type: 'color', color: 'blue' });
  expect(all.commandFor('ink')).toEqual({ type: 'color', color: null });
});

it('with words of several colours should name none', () => {
  const look = { ...plain, color: undefined };

  expect(colorInBar({ look, ink: 'blue', marked: null }).shown).toBeUndefined();
});
