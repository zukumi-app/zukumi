import { expect, it, vi } from 'vitest';
import { phoneItems } from './phone-items';
import type { ViewAction } from './view-actions';

function itemsWith(act: (action: ViewAction) => void, hasMap = false) {
  return phoneItems({
    text: (key, values) => [key, ...Object.values(values ?? {})].join(' '),
    percent: '34%',
    hasMap,
    hasFrameList: false,
    act,
  });
}

it('BAR-06: with a phone should begin with the zoom, then the whole board, map and frames', () => {
  const labels = itemsWith(vi.fn<(action: ViewAction) => void>()).map((group) =>
    group.map(({ label }) => label),
  );

  expect(labels).toEqual([
    ['zoom.out', 'zoom.toHundred 34%', 'zoom.in'],
    ['zoom.all', 'zoom.map', 'frames.label'],
  ]);
});

it.each([
  ['zoom.out', 'zoom_out', true],
  ['zoom.toHundred 34%', 'zoom_reset', true],
  ['zoom.in', 'zoom_in', true],
  ['zoom.all', 'show_all', false],
] as const)('BAR-06: with %s chosen should do %s and stay open: %s', (label, action, isStaying) => {
  const act = vi.fn<(action: ViewAction) => void>();
  const item = itemsWith(act)
    .flat()
    .find((candidate) => candidate.label === label);
  const event = new Event('select', { cancelable: true });

  item?.onSelect?.(event);

  expect(act).toHaveBeenCalledExactlyOnceWith(action);
  expect(event.defaultPrevented).toBe(isStaying);
});

it('BAR-06: with the map open should say so in the menu and close it from there', () => {
  const act = vi.fn<(action: ViewAction) => void>();
  const map = itemsWith(act, true)
    .flat()
    .find(({ label }) => label === 'zoom.map');

  map?.onUpdateChecked?.(false);

  expect(map?.checked).toBe(true);
  expect(act).toHaveBeenCalledExactlyOnceWith('map');
});
