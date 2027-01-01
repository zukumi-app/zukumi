import { expect, it, vi } from 'vitest';
import { partItems, type ViewAction } from './view-actions';

function itemsWith(act: (action: ViewAction) => void, hasFrameList = false) {
  return partItems({
    text: (key) => key,
    mapKeys: [{ value: 'M' }],
    hasMap: false,
    hasFrameList,
    act,
  });
}

it('ZFL-02 AK3: with the menu of the view open should offer the map with its shortcut, and the frames', () => {
  const items = itemsWith(vi.fn<(action: ViewAction) => void>());

  expect(items.map(({ label, kbds, checked }) => [label, kbds, checked])).toEqual([
    ['zoom.map', [{ value: 'M' }], false],
    ['frames.label', undefined, false],
  ]);
});

it('OBJ-05 AK2: with the list of frames open should say so in the menu and close it from there', () => {
  const act = vi.fn<(action: ViewAction) => void>();
  const [, frames] = itemsWith(act, true);

  frames?.onUpdateChecked?.(false);

  expect(frames?.checked).toBe(true);
  expect(act).toHaveBeenCalledExactlyOnceWith('frames');
});
