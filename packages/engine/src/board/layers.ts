import type { BoardObject, Id, Point, Rect } from '@zukumi/model';
import type { DrawGroup } from '../kinds/draw-item.ts';
import type { Mark } from '../render/encode.ts';
import type { Layer } from '../render/painter.ts';
import type { Scene } from '../scene/scene.ts';
import { type SceneObject, targetsOf } from '../scene/scene-object.ts';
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
  readonly content: Content;
}

type Content = Pick<Layer, 'groups' | 'marks'>;

/** Where a layer lies, and what its content depends on. */
interface LayerLook extends Pick<Layer, 'lift' | 'offset'> {
  readonly causes: readonly unknown[];
}
const ON_BOARD = { lift: LIFT.board, offset: NOWHERE };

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

interface Picture extends Arrangement {
  readonly moves: readonly Move[];
  readonly following: Followers;
  /** Everything that is not where the scene has it. */
  readonly moving: ReadonlySet<Id>;
}

/** Sorts what is to be seen into layers, and keeps those that have not changed. */
export class LayerStack {
  readonly #remembered = new Map<string, Remembered>();
  #lastRevision = 0;
  #followers: Followers = { causes: [null], all: [], alongside: new Map(), between: [] };

  arrange(arrangement: Arrangement): Layer[] {
    const picture = this.#pictureOf(arrangement);
    const { marks, marquee, guides, foreign } = arrangement;
    const layers = [
      this.#boardLayer(picture),
      this.#layer('marks', { ...ON_BOARD, causes: [marks] }, () => ({ groups: [], marks })),
      ...this.#connectorLayer(picture),
      ...foreign.map((move) => this.#foreignLayer(picture, move)),
      ...this.#expandedLayer(picture),
      ...this.#heldLayer(picture),
      ...this.#extraLayers(arrangement),
      this.#layer('gesture', { ...ON_BOARD, causes: [marquee, guides] }, () => ({
        groups: [],
        marks: [...(marquee === null ? [] : [{ type: 'area', rect: marquee } as const]), ...guides],
      })),
    ];
    const kept = new Set(layers.map(({ key }) => key));
    for (const key of this.#remembered.keys()) if (!kept.has(key)) this.#remembered.delete(key);
    return layers;
  }

  #pictureOf(arrangement: Arrangement): Picture {
    const { scene, held, foreign, motionRevision } = arrangement;
    // Copies leave everything on the board as it is.
    const moves = [...(held === null || held.copies ? [] : [held]), ...foreign];
    const following = this.#followersOf(scene, moves, motionRevision);
    const moving = new Set(moves.flatMap(({ objects }) => [...objects]));
    for (const { object } of following.all) moving.add(object.id);
    return { ...arrangement, moves, following, moving };
  }

  #layer(key: string, { causes, lift, offset }: LayerLook, content: () => Content): Layer {
    return { key, lift, offset, ...this.#remember(key, causes, content) };
  }

  /** Everything that lies still. */
  #boardLayer({ scene, motionRevision, expanded, announced, moving }: Picture): Layer {
    const causes = [scene.revision, motionRevision, expanded, announced];
    const isThere = (id: Id): boolean => !moving.has(id) && !announced.places.has(id);
    return this.#layer('board', { ...ON_BOARD, causes }, () => ({
      groups: scene.layers
        .filter(({ object }) => isThere(object.id))
        .filter((entry) => entry !== expanded)
        .map((entry) => scene.groupAmong(entry, isThere)),
      marks: [],
    }));
  }

  /** With one end at something that moves. */
  #connectorLayer({ scene, motionRevision, moves, following: { between } }: Picture): Layer[] {
    if (between.length === 0) return [];
    const shiftOf = (id: Id): Point =>
      moves.find(({ objects }) => objects.has(id))?.offset ?? NOWHERE;
    const offsets = moves.flatMap(({ offset: { x, y } }) => [x, y]);
    const causes = [scene.revision, motionRevision, ...offsets];
    return [
      this.#layer('connectors', { ...ON_BOARD, causes }, () => ({
        groups: scene.shiftedGroupsOf(between, shiftOf),
        marks: [],
      })),
    ];
  }

  #foreignLayer(picture: Picture, move: ForeignMove): Layer {
    const { scene, motionRevision } = picture;
    const causes = [scene.revision, motionRevision];
    return this.#layer(move.key, { causes, lift: LIFT.foreign, offset: move.offset }, () => ({
      groups: groupsOf(scene, entriesOf(picture, move)),
      marks: [],
    }));
  }

  #expandedLayer({ scene, expanded }: Picture): Layer[] {
    if (expanded === null) return [];
    const causes = [scene.revision, expanded];
    return [
      this.#layer('expanded', { causes, lift: LIFT.expanded, offset: NOWHERE }, () => ({
        groups: [scene.expandedGroupOf(expanded)],
        marks: [],
      })),
    ];
  }

  #heldLayer(picture: Picture): Layer[] {
    const { scene, held, motionRevision } = picture;
    if (held === null) return [];
    const causes = [scene.revision, motionRevision];
    const lift = held.isPushed ? LIFT.board : LIFT.held;
    return [
      this.#layer('held', { causes, lift, offset: held.offset }, () => {
        const entries = entriesOf(picture, held);
        const chosen = held.isPushed
          ? []
          : entries.filter(({ object }) => held.objects.has(object.id));
        return {
          groups: groupsOf(scene, entries),
          marks: chosen.flatMap(selectionMarks),
        };
      }),
    ];
  }

  /** What is not on the board yet. */
  #extraLayers({ announced, ghost }: Arrangement): Layer[] {
    const { groups } = announced;
    const layers =
      groups.length === 0
        ? []
        : [
            this.#layer('announced', { ...ON_BOARD, causes: [announced] }, () => ({
              groups,
              marks: [],
            })),
          ];
    if (ghost === null) return layers;
    const look = { causes: [ghost.group], lift: LIFT.board, offset: ghost.at };
    const ghostly = this.#layer('ghost', look, () => ({ groups: [ghost.group], marks: [] }));
    return [...layers, ghostly];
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
    build: () => Content,
  ): Content & Pick<Layer, 'revision'> {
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

/** What moves together only jumps over what comes along. */
function groupsOf(scene: Scene, entries: readonly SceneObject[]): DrawGroup[] {
  const ids = new Set(entries.map(({ object }) => object.id));
  return entries.map((entry) => scene.groupAmong(entry, (id) => ids.has(id)));
}

/** What moves together, with the connectors that go along. */
function entriesOf({ scene, following }: Picture, { objects }: Move): SceneObject[] {
  const alongside = following.alongside.get(objects) ?? copiedConnectors(objects, scene);
  return scene.layers.filter(
    ({ object }) =>
      (objects.has(object.id) && object.kind !== 'connector') || alongside.has(object.id),
  );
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
