import { expect, it } from 'vitest';
import { KeyMute } from './key-mute';

it('with writing cut off should ignore keys until the person pauses for 1.5 seconds', () => {
  const mute = new KeyMute();
  mute.start(0);

  expect(mute.swallows(1000)).toBe(true);
  expect(mute.swallows(2400)).toBe(true);
  expect(mute.swallows(3900)).toBe(false);
});

it('with a click should listen again at once', () => {
  const mute = new KeyMute();
  mute.start(0);

  mute.end();

  expect(mute.swallows(10)).toBe(false);
});
