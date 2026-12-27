import type { BoardObject, Id, Point, Rect } from '@zukumi/model';
import type { DrawGroup } from '../kinds/draw-item.ts';
import type { Mark } from '../render/encode.ts';
import type { Layer } from '../render/painter.ts';
import { type Scene, type SceneObject, targetsOf } from '../scene/scene.ts';
import { selectionMarks } from './marks.ts';
import type { ForeignMove } from './others.ts';
import type { Held } from './hand.ts';
import type { Announced } from './previews.ts';

const NOWHERE: Point = { x: 0, y: 0 };
/** How strong the shadow is, from 0 on the board to 1 in the hand. */
const LIFT = {
  board: 0,
  /** Paper that shows more than fits on it. */
  expanded: 0.4,
  /** Objects other people move. */
  foreign: 0.5,
  held: 1,
} as const;

interface Remembered {
  readonly causes: readonly unknown[];
  readonly revision: number;
  readonly content: Pick<Layer, 'groups' | 'marks'>;
}

type Move = Pick<ForeignMove, 'objects' | 'offset'>;

interface Followers {
  readonly causes: readonly unknown[];
  readonly all: readonly SceneObject[];
  /** By the objects they move with. */
  readonly alongside: ReadonlyMap<ReadonlySet<Id>, Set<Id>>;
  /** With ends that move differently. */
  readonly between: readonly SceneObject[];
}

/** What one picture consists of, besides the objects lying on the board. */
export interface Arrangement {
  readonly scene: Scene;
  readonly held: Held | null;
  readonly foreign: readonly ForeignMove[];
  readonly expanded: SceneObject | null;
  /** Marks of objects that lie still, under everything that moves. */
  readonly marks: readonly Mark[];
  readonly marquee: Rect | null;
  /** Lines that show what something in motion lines up with. */
  readonly guides: readonly Mark[];
  /** What a click would create, with the place of its zero point. */
  readonly ghost: { readonly group: DrawGroup; readonly at: Point } | null;
  /** What waits for a confirmation, above everything else on the board. */
  readonly announced: Announced;
  /** Changes when objects start or stop moving. */
  readonly motionRevision: string;
}

/** Sorts what is to be seen into layers, and keeps those that have not changed. */
export class LayerStack {
  readonly #remembered = new Map<string, Remembered>();
  #lastRevision = 0;
  #followers: Followers = { causes: [null], all: [], alongside: new Map(), between: [] };

  arrange(arrangement: Arrangement): Layer[] {
    const { scene, held, foreign, expanded, marks, marquee, guides, ghost, motionRevision } =
      arrangement;
    const { announced } = arrangement;
    // Copies leave everything on the board as it is.
    const moves = [...(held === null || held.copies ? [] : [held]), ...foreign];
    const following = this.#followersOf(scene, moves, motionRevision);
    const shiftOf = (id: Id): Point =>
      moves.find(({ objects }) => objects.has(id))?.offset ?? NOWHERE;
    const moving = new Set(moves.flatMap(({ objects }) => [...objects]));
    for (const { object } of following.all) moving.add(object.id);
    const { revision } = scene;
    const before = new Set(this.#remembered.keys());
    const layer = (
      key: string,
      causes: readonly unknown[],
      lift: number,
      offset: Point,
      content: () => Pick<Layer, 'groups' | 'marks'>,
    ): Layer => {
      before.delete(key);
      return { key, lift, offset, ...this.#remember(key, causes, content) };
    };
    const entriesOf = ({ objects }: Move): SceneObject[] => {
      const alongside = following.alongside.get(objects) ?? copiedConnectors(objects, scene);
      return scene.layers.filter(
        ({ object }) =>
          (objects.has(object.id) && object.kind !== 'connector') || alongside.has(object.id),
      );
    };

    const layers = [
      layer('board', [revision, motionRevision, expanded, announced], LIFT.board, NOWHERE, () => ({
        groups: scene.layers
          .filter(({ object: { id } }) => !moving.has(id) && !announced.places.has(id))
          .filter((entry) => entry !== expanded)
          .map((entry) => scene.groupOf(entry)),
        marks: [],
      })),
      layer('marks', [marks], LIFT.board, NOWHERE, () => ({ groups: [], marks })),
      ...(following.between.length === 0
        ? []
        : [
            layer(
              'connectors',
              [revision, motionRevision, ...moves.flatMap(({ offset: { x, y } }) => [x, y])],
              LIFT.board,
              NOWHERE,
              () => ({
                groups: scene.shiftedGroupsOf(following.between, shiftOf),
                marks: [],
              }),
            ),
          ]),
      ...foreign.map((move) =>
        layer(move.key, [revision, motionRevision], LIFT.foreign, move.offset, () => ({
          groups: entriesOf(move).map((entry) => scene.groupOf(entry)),
          marks: [],
        })),
      ),
      ...(expanded === null
        ? []
        : [
            layer('expanded', [revision, expanded], LIFT.expanded, NOWHERE, () => ({
              groups: [scene.expandedGroupOf(expanded)],
              marks: [],
            })),
          ]),
      ...(held === null
        ? []
        : [
            layer(
              'held',
              [revision, motionRevision],
              held.isPushed ? LIFT.board : LIFT.held,
              held.offset,
              () => {
                const entries = entriesOf(held);
                return {
                  groups: entries.map((entry) => scene.groupOf(entry)),
                  marks: held.isPushed
                    ? []
                    : entries
                        .filter(({ object }) => held.objects.has(object.id))
                        .flatMap(selectionMarks),
                };
              },
            ),
          ]),
      ...(announced.groups.length === 0
        ? []
        : [
            layer('announced', [announced], LIFT.board, NOWHERE, () => ({
              groups: announced.groups,
              marks: [],
            })),
          ]),
      ...(ghost === null
        ? []
        : [
            layer('ghost', [ghost.group], LIFT.board, ghost.at, () => ({
              groups: [ghost.group],
              marks: [],
            })),
          ]),
      layer('gesture', [marquee, guides], LIFT.board, NOWHERE, () => ({
        groups: [],
        marks: [...(marquee === null ? [] : [{ type: 'area', rect: marquee } as const]), ...guides],
      })),
    ];
    for (const key of before) this.#remembered.delete(key);
    return layers;
  }

  /** Connectors with something on its way. Those that move as a whole need no new way. */
  #followersOf(scene: Scene, moves: readonly Move[], motionRevision: string): Followers {
    const causes = [scene.revision, motionRevision];
    if (this.#followers.causes.every((cause, index) => cause === causes[index])) {
      return this.#followers;
    }
    const moving = new Set(moves.flatMap(({ objects }) => [...objects]));
    const all = moving.size === 0 ? [] : scene.connectorsWith(moving);
    const alongside = new Map(moves.map(({ objects }) => [objects, new Set<Id>()]));
    const between = all.filter(({ object }) => {
      const move = moves.find(({ objects }) => movesAlong(object, objects));
      if (move === undefined) return true;
      alongside.get(move.objects)?.add(object.id);
      return false;
    });
    this.#followers = { causes, all, alongside, between };
    return this.#followers;
  }

  #remember(
    key: string,
    causes: readonly unknown[],
    build: () => Pick<Layer, 'groups' | 'marks'>,
  ): Pick<Layer, 'groups' | 'marks' | 'revision'> {
    const known = this.#remembered.get(key);
    if (known?.causes.every((cause, index) => cause === causes[index]) === true) {
      return { ...known.content, revision: known.revision };
    }
    this.#lastRevision += 1;
    const content = build();
    this.#remembered.set(key, { causes, content, revision: this.#lastRevision });
    return { ...content, revision: this.#lastRevision };
  }
}

/** Copies only include connectors that would not lose an end. */
function copiedConnectors(objects: ReadonlySet<Id>, scene: Scene): Set<Id> {
  const copied = [...objects].filter((id) => {
    const object = scene.get(id)?.object;
    return object?.kind === 'connector' && movesAlong(object, objects);
  });
  return new Set(copied);
}

/** Whether both ends go the same way. A free end only moves with the connector itself. */
function movesAlong(connector: BoardObject, objects: ReadonlySet<Id>): boolean {
  const targets = targetsOf(connector);
  const hasFreeEnd = targets.length < 2;
  return targets.every((id) => objects.has(id)) && (!hasFreeEnd || objects.has(connector.id));
}
