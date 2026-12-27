import type { Id } from '@zukumi/model';
import type { Scene } from '../scene/scene.ts';

type GroupedScene = Pick<Scene, 'get' | 'membersOf'>;

/**
 * What a click on an object selects: everything in the outermost group around it that is not open.
 * A group is open while only a part of it is selected.
 */
export function unitOf(object: Id, selected: ReadonlySet<Id>, scene: GroupedScene): readonly Id[] {
  const groups = scene.get(object)?.object.props.groups ?? [];
  const closed = groups.find((group) => !isOpen(group, selected, scene));
  return closed === undefined ? [object] : scene.membersOf(closed);
}

/** How many nested groups around the whole selection are open. */
export function openLevels(selected: ReadonlySet<Id>, scene: GroupedScene): number {
  const [first = [], ...others] = [...selected].map(
    (id) => scene.get(id)?.object.props.groups ?? [],
  );
  const closed = first.findIndex(
    (group, level) =>
      others.some((groups) => groups[level] !== group) || !isOpen(group, selected, scene),
  );
  return closed === -1 ? first.length : closed;
}

function isOpen(group: Id, selected: ReadonlySet<Id>, scene: GroupedScene): boolean {
  const members = scene.membersOf(group);
  const count = members.filter((id) => selected.has(id)).length;
  return count > 0 && count < members.length;
}
