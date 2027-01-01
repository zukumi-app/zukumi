import { expect, it } from 'vitest';
import { panelRoom } from './panel-room';

const measured = {
  side: 'bottom',
  toolbar: { x: 400, y: 200, width: 600, height: 664 },
  offers: { x: 556, y: 200, width: 288, height: 600 },
  zoom: { x: 1300, y: 812, width: 128, height: 52 },
  panel: { x: 1080, y: 12, width: 348, height: 176 },
} as const;

it('with a menu beside the panel should give the panel the height of the menu', () => {
  expect(panelRoom(measured)).toEqual({ isBeside: true, gained: 612 });
});

it('with a map above the zoom should end above the map', () => {
  const zoom = { ...measured.zoom, height: 252 };

  expect(panelRoom({ ...measured, zoom }).gained).toBe(412);
});

it('with the map higher than the menu should gain nothing', () => {
  const zoom = { ...measured.zoom, height: 700 };

  expect(panelRoom({ ...measured, zoom }).gained).toBe(0);
});

it('with the toolbar at the top should not care for the zoom', () => {
  const zoom = { ...measured.zoom, height: 252 };

  expect(panelRoom({ ...measured, zoom, side: 'top' }).gained).toBe(612);
});

it.each(['left', 'right'] as const)('with the toolbar on the %s should gain nothing', (side) => {
  expect(panelRoom({ ...measured, side })).toEqual({ isBeside: true, gained: 0 });
});

it('with the menu in the way should say so', () => {
  const panel = { ...measured.panel, x: 12, width: 1000 };

  expect(panelRoom({ ...measured, panel })).toEqual({ isBeside: false, gained: 0 });
});

it.each(['offers', 'panel'] as const)('without %s should change nothing', (part) => {
  const none = { x: 0, y: 0, width: 0, height: 0 };

  expect(panelRoom({ ...measured, [part]: none })).toEqual({ isBeside: true, gained: 0 });
});
