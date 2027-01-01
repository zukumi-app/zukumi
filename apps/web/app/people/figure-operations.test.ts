import { figureLabel, type BoardObject, type DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { dropPerson, figureInFrame, figureSize } from './figure-operations';
import { figuresByPerson } from './figures-by-person';
import { groupPlan, peopleToFrames } from './people-plans';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const newId = () => id(99);
const frame = boardObject('frame', { x: 0, y: 0, width: 600, height: 400 }, { id: id(1) });
const figure = boardObject('person_figure', { person: 'mira', x: 900, y: 900 }, { id: id(2) });

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}

it('WRK-09 AK1: with a person dropped on free space should put a figure around the pointer', () => {
  const operation = dropPerson('mira', undefined, { x: 500, y: 700 }, { view: viewOf(), newId });

  expect(operation).toMatchObject({
    op: 'create',
    object: id(99),
    kind: 'person_figure',
    props: {
      person: 'mira',
      x: 500 - figureSize.width / 2,
      y: 700 - figureSize.height / 2,
      parent: null,
    },
  });
});

it('WRK-09 AK1: with a person dropped on a frame should put the figure into it', () => {
  const operation = dropPerson('mira', frame, { x: 300, y: 200 }, { view: viewOf(frame), newId });

  expect(operation).toMatchObject({ op: 'create', props: { parent: frame.id } });
});

it('WRK-09 AK2: with a figure on the board already should put another one', () => {
  const view = viewOf(frame, figure);

  const operation = dropPerson('mira', frame, { x: 300, y: 200 }, { view, newId });

  expect(operation).toMatchObject({ op: 'create', object: id(99), props: { parent: frame.id } });
});

it('WRK-09 AK6: with a frame chosen from the menu should find a free place in it', () => {
  const taken = [{ x: 0, y: 0, width: 300, height: 100 }];

  const operation = figureInFrame('mira', frame, taken, { view: viewOf(frame), newId });

  expect(operation).toMatchObject({ op: 'create', props: { parent: frame.id } });
  const { x, y } = operation.props;
  expect(x >= 300 || y >= 100).toBe(true);
});

it('WRK-10 AK1: with groups should make a titled frame for each and one figure per person', () => {
  let next = 10;
  const view = viewOf(figure);
  const groups = [
    { title: 'Group 1', people: ['mira', 'tom'] },
    { title: 'Group 2', people: ['zoe'] },
  ];

  const { frames, moves } = groupPlan(groups, { x: 0, y: 0 }, { view, newId: () => id(next++) });

  expect(frames.map(({ title }) => title)).toEqual(['Group 1', 'Group 2', '', '']);
  const [one, two] = frames.map(({ operation }) => operation.object);
  expect(moves).toMatchObject([{ object: figure.id, props: { parent: one } }]);
  expect(frames.at(-1)?.operation.props).toMatchObject({ person: 'zoe', parent: two });
});

it('WRK-10 AK1: with two people in a group should leave room for both names side by side', () => {
  let next = 10;
  const groups = [{ title: 'Group 1', people: ['tom', 'zoe'] }];

  const { frames } = groupPlan(groups, { x: 0, y: 0 }, { view: viewOf(), newId: () => id(next++) });

  const [tom, zoe] = frames.slice(1).map(({ operation }) => operation.props.x);
  expect(Number(zoe) - Number(tom)).toBeGreaterThanOrEqual(figureLabel.width);
});

it('WRK-10 AK1: with more people than a frame has room for should let it grow', () => {
  let next = 10;
  const people = Array.from({ length: 40 }, (_, index) => `person-${String(index)}`);
  const surroundings = { view: viewOf(frame), newId: () => id(next++) };

  const { frames, moves } = peopleToFrames(new Map([[frame, people]]), () => [], surroundings);

  expect(frames).toHaveLength(40);
  expect(moves).toMatchObject([{ object: frame.id }]);
  expect(Number(moves[0]?.props.height)).toBeGreaterThan(400);
});

it('WRK-10 AK1: with several figures of a person should move one of them and leave the others', () => {
  const other = boardObject('person_figure', { person: 'mira' }, { id: id(3) });
  const view = viewOf(frame, other, figure);

  const { frames, moves } = peopleToFrames(new Map([[frame, ['mira']]]), () => [], { view, newId });

  expect(frames).toEqual([]);
  expect(moves).toMatchObject([{ op: 'set', object: figure.id, props: { parent: frame.id } }]);
});

it('WRK-09 AK2: with figures on the board should find each by its person', () => {
  expect(figuresByPerson(viewOf(frame, figure)).get('mira')?.id).toBe(figure.id);
});
