import type { BoardSummary, PlaceChoice } from '@zukumi/model/service';
import { afterEach, expect, it, vi, type Mock } from 'vitest';
import { dragLeave, dragOver, endDrag, isTarget, startDrag, takeDropped } from './dragged-board';

const club: PlaceChoice = { type: 'team', team: 'club', project: null };
const spring: PlaceChoice = { type: 'team', team: 'club', project: 'spring' };

function board(right: BoardSummary['right']): BoardSummary {
  return {
    id: 'tools',
    name: 'Tools',
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    right,
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: null,
    present: [],
  };
}

type StartEvent = Parameters<typeof startDrag>[0] & Parameters<typeof dragOver>[0];

function dragEvent(): { event: StartEvent; preventDefault: Mock<() => void> } {
  const preventDefault = vi.fn<() => void>();
  return { event: { dataTransfer: { effectAllowed: 'all' }, preventDefault }, preventDefault };
}

afterEach(endDrag);

it('ZUG-08 AK1: with a board over a place should mark only this place and let it drop there', () => {
  const { event, preventDefault } = dragEvent();
  startDrag(event, board('full'));

  dragOver(event, spring);

  expect([isTarget(spring), isTarget(club)]).toEqual([true, false]);
  expect(preventDefault).toHaveBeenCalledOnce();
});

it('ZUG-08 AK1: with a board dropped should hand it over once', () => {
  startDrag(dragEvent().event, board('full'));

  const dropped = [takeDropped(), takeDropped()];

  expect(dropped).toEqual([board('full'), null]);
});

it('ZUG-08 AK4: with a board the person cannot move should not let it drop anywhere', () => {
  const { event, preventDefault } = dragEvent();
  startDrag(event, board('edit'));

  dragOver(event, club);

  expect(preventDefault).not.toHaveBeenCalled();
  expect(isTarget(club)).toBe(false);
});

it('ZUG-08 AK1: with the pointer gone from a place should no longer mark it', () => {
  const { event } = dragEvent();
  startDrag(event, board('full'));
  dragOver(event, club);

  dragLeave();

  expect(isTarget(club)).toBe(false);
});
