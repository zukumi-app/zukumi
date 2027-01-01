import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { shownHeights } from './shown-heights';
import { boardObject, viewOf } from './test-support';

const kanban = boardObject('kanban', { height: 300 });
const engine = {
  sizeOf: ({ id }: BoardObject) => ({ width: 700, height: id === kanban.id ? 900 : 0 }),
};

it('with a kanban board full of cards should know how high the canvas shows it', () => {
  expect(shownHeights(engine, viewOf(kanban))(kanban.id)).toBe(900);
});

it('with an object that is gone should know nothing', () => {
  expect(shownHeights(engine, viewOf())(kanban.id)).toBeUndefined();
});
