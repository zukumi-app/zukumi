import {
  kinds,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import type { Command } from '../contract.ts';
import { clamp, union, rounded } from '../geometry.ts';
import { canTurn, cornerLimitsOf, reshapingOf } from '../kinds/reshaping.ts';
import { asShown, propsFor } from '../kinds/reshapes.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { arrangeOperations } from './arrange-commands.ts';
import { moveOperations } from './commands.ts';
import { openLevels } from './grouping.ts';

/** Commands that change the selected objects at once. */
export type EditCommand = Extract<
  Command,
  {
    type:
      | 'align'
      | 'ungroup'
      | 'lock'
      | 'unlock'
      | 'distribute'
      | 'to_front'
      | 'to_back'
      | 'to_top'
      | 'to_bottom'
      | 'even_font_sizes'
      | 'resize'
      | 'turn_to'
      | 'move_to';
  }
>;

type Resize = Extract<Command, { type: 'resize' }>;

/** What a command changes in the document. Fixed objects stay as they are. */
export function editOperations(
  command: EditCommand,
  selected: ReadonlySet<Id>,
  scene: SceneView,
  document: DocumentView,
): Operation[] {
  const entries = scene.layers.filter(
    ({ object }) => selected.has(object.id) && !scene.isFixed(object),
  );
  if (command.type === 'resize') {
    return entries
      .filter(({ object }) => kinds[object.kind].abilities.resizes !== 'none')
      .flatMap((entry) => {
        const shown = asShown(entry.object, scene.surroundingsOf(entry).sizeOf);
        return setOperation(entry, propsFor(shown, resized(entry, command), entry.box));
      });
  }
  if (command.type === 'turn_to') {
    const rotation = rounded(((command.rotation % 360) + 360) % 360) % 360;
    return entries
      .filter(({ object }) => canTurn(object))
      .flatMap((entry) => setOperation(entry, { rotation }));
  }
  if (command.type === 'move_to') {
    const movable = entries.filter(({ object }) => !scene.isAnchored(object));
    return movedTo(command, movable, document);
  }
  if (command.type === 'even_font_sizes') return evenFontSizes(entries, scene);
  return arrangeOperations(command, selected, scene, openLevels(selected, scene));
}

/** Everything together, with its top left corner at this place. */
function movedTo(
  { x, y }: Point,
  movable: readonly SceneObject[],
  document: DocumentView,
): Operation[] {
  const bounds = union(movable.map(({ rect }) => rect));
  if (bounds === null) return [];
  const by = { x: rounded(x - bounds.x), y: rounded(y - bounds.y) };
  if (by.x === 0 && by.y === 0) return [];
  const ids = movable.map(({ object }) => object.id);
  return moveOperations(document, ids, by);
}

/** The top left corner stays. A size out of range becomes the closest one that is allowed. */
function resized({ object, box }: SceneObject, { width, height }: Resize): TurnedRect {
  // The height of a text follows from its letters.
  const isCorner = width === undefined && height !== undefined;
  const limits = isCorner ? cornerLimitsOf(object, box) : reshapingOf(object).limits;
  const { keepsRatio, least, most } = limits;
  const share = width === undefined ? (height ?? box.height) / box.height : width / box.width;
  const wanted = keepsRatio
    ? { width: box.width * share, height: box.height * share }
    : { width: width ?? box.width, height: height ?? box.height };
  return {
    ...box,
    width: clamp(wanted.width, least.width, most.width),
    height: clamp(wanted.height, least.height, most.height),
  };
}

/** Only what differs is saved, so that other changes at the same time remain. */
function setOperation(
  { object }: SceneObject,
  props: Readonly<Record<string, unknown>>,
): Operation[] {
  const known: Readonly<Record<string, unknown>> = { ...object.props };
  const changed = Object.entries(props)
    .map(([name, value]) => [name, typeof value === 'number' ? rounded(value) : value] as const)
    .filter(
      ([name, value]) =>
        known[name] !== value && JSON.stringify(known[name]) !== JSON.stringify(value),
    );
  if (changed.length === 0) return [];
  return [{ op: 'set', object: object.id, props: Object.fromEntries(changed) }];
}

/** The limit counts at scale 1, so that a note made larger later enlarges its text as well. */
function evenFontSizes(entries: readonly SceneObject[], scene: SceneView): Operation[] {
  const notes = entries.flatMap(({ object }) => (object.kind === 'note' ? [object] : []));
  const sizes = notes.flatMap((note) => scene.naturalFontSize(note) ?? []);
  if (notes.length < 2 || sizes.length === 0) return [];
  const smallest = Math.min(...sizes);
  return notes.flatMap(({ id, props }): Operation[] => {
    const fontSizeLimit = clamp(rounded(smallest / props.scale), 1, 400);
    if (fontSizeLimit === props.fontSizeLimit) return [];
    return [{ op: 'set', object: id, props: { fontSizeLimit } }];
  });
}
