import { kinds, type DocumentView, type ObjectOf, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, savedWith } from '../../board/test-support';
import {
  addChild,
  addSibling,
  branchTargets,
  canChangeSide,
  changeSide,
  growingSides,
  hangOn,
  shiftTopic,
  topicsOf,
} from './mindmap-operations';

type Topic = ObjectOf<'mindmap_node'>;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const added = id(99);

function topic(number: number, props: Partial<Topic['props']> = {}): Topic {
  return boardObject('mindmap_node', props, { id: id(number) });
}
const root = topic(1);
const first = topic(2, { branch: root.id, rank: 'V00001', side: 'left', color: 'petrol' });
const second = topic(3, { branch: root.id, rank: 'V00002', side: 'left' });
const other = topic(4, { branch: root.id, rank: 'V00001', side: 'right' });
const leaf = topic(5, { branch: first.id, rank: 'V00001' });
const all = [root, first, second, other, leaf];

function viewOf(...topics: Topic[]): DocumentView {
  const byId = new Map(topics.map((entry) => [entry.id, entry]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}
const view = viewOf(...all);

/** The map after the operations. */
function after(operations: readonly Operation[]): DocumentView {
  const topics = new Map(all.map((entry) => [entry.id, entry]));
  for (const operation of operations) {
    const { object } = operation;
    const props = 'props' in operation ? operation.props : {};
    const before = topics.get(object) ?? topic(99);
    const saved = savedWith(before, { ...props });
    if (saved.kind === 'mindmap_node') topics.set(object, saved);
  }
  return viewOf(...topics.values());
}
const idsOf = (branch: Topic, changed: DocumentView, side?: 'left' | 'right') =>
  topicsOf(branch.id, changed, side).map((entry) => entry.id);

it('OBJ-11 AK1: with Tab on the root should grow to the right', () => {
  const changed = after(addChild(root, added, view));

  expect(idsOf(root, changed, 'right')).toEqual([other.id, added]);
});

it('OBJ-11 AK3: with the left side of the root chosen should grow there, below the others', () => {
  const changed = after(addChild(root, added, view, 'left'));

  expect(idsOf(root, changed, 'left')).toEqual([first.id, second.id, added]);
  expect(idsOf(root, changed, 'right')).toEqual([other.id]);
});

it('OBJ-11 AK3: with the root should offer both sides, with others the one of their branch', () => {
  expect(growingSides(root, view)).toEqual(['left', 'right']);
  expect(growingSides(leaf, view)).toEqual(['left']);
});

it('OBJ-11 AK1: with Tab on a topic should add one below its others, in the same colour', () => {
  const [created] = addChild(first, added, view);

  expect(created).toMatchObject({ op: 'create', props: { branch: first.id, color: 'petrol' } });
  expect(idsOf(first, after(created === undefined ? [] : [created]))).toEqual([leaf.id, added]);
});

it('OBJ-11 AK2: with Tab on a collapsed topic should open it', () => {
  const collapsed = topic(2, { ...first.props, collapsed: true });

  expect(addChild(collapsed, added, view)[0]).toMatchObject({ props: { collapsed: false } });
});

it('OBJ-11 AK1: with Enter should add a neighbour right below on the same side', () => {
  const changed = after(addSibling(first, added, view));

  expect(idsOf(root, changed, 'left')).toEqual([first.id, added, second.id]);
});

it('OBJ-11 AK1: with Enter on the root should add a topic to it', () => {
  expect(idsOf(root, after(addSibling(root, added, view)))).toContain(added);
});

it('OBJ-11: with a new topic should be valid', () => {
  const [created] = addChild(leaf, added, view);
  const props = created?.op === 'create' ? created.props : null;

  expect(kinds.mindmap_node.createSchema.safeParse(props).success).toBe(true);
});

it('OBJ-11 AK2: with a topic hung on elsewhere should take its place at the end', () => {
  const changed = after([hangOn(second, first, view)]);

  expect(idsOf(first, changed)).toEqual([leaf.id, second.id]);
  expect(idsOf(root, changed, 'left')).toEqual([first.id]);
});

it('OBJ-11 AK2: with targets offered should leave out the branch itself and its place now', () => {
  expect(branchTargets(first, view).map((target) => target.id)).toEqual([second.id, other.id]);
});

it('OBJ-11 AK1: with a topic moved down should change places on its side only', () => {
  const operation = shiftTopic(first, 1, view);

  expect(idsOf(root, after(operation === null ? [] : [operation]), 'left')).toEqual([
    second.id,
    first.id,
  ]);
  expect(shiftTopic(other, 1, view)).toBeNull();
});

it('OBJ-11 AK1: with a topic next to the root should be able to change sides, further out not', () => {
  expect(changeSide(first)).toMatchObject({ props: { side: 'right' } });
  expect([root, first, leaf].map((entry) => canChangeSide(entry, view))).toEqual([
    false,
    true,
    false,
  ]);
});

it.each(['compact', 'regular'] as const)(
  'OBJ-11: with a %s topic should add others of the same size',
  (density) => {
    const beside = topic(6, { branch: root.id, density });
    const around = viewOf(root, beside);

    const [child] = addChild(beside, added, around);
    const [sibling] = addSibling(beside, added, around);

    expect(child).toMatchObject({ op: 'create', props: { density } });
    expect(sibling).toMatchObject({ op: 'create', props: { density } });
  },
);
