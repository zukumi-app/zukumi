import { signOn } from './sign.ts';
import type { Id, Point, Rect, SearchHit } from '@zukumi/model';
import { areLaterPartsHere, later } from '../later/index.ts';
import type { Mark } from '../render/encode.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Guide } from '../snapping/snap.ts';
import type { GuideLabels } from './guide-labels.ts';
import type { Hits } from './hits.ts';
import type { Interaction } from './interaction.ts';
import { glowOf, guideMarks, marksOf } from './marks.ts';
import { shownAt } from './viewport.ts';
import type { BoardParts } from './board-parts.ts';

const NO_MARKS: readonly Mark[] = [];

interface Shown {
  readonly ids: readonly Id[];
  readonly focus: Id | null;
  readonly places: ReadonlyMap<Id, Rect>;
  readonly target: Id | null;
  readonly dock: Point | null;
  readonly chosenGrip: Interaction['chosenGrip'];
  readonly chosenCaption: Interaction['chosenCaption'];
  readonly chosenLine: Interaction['chosenLine'];
  readonly lineBelow: Interaction['lineBelow'];
  readonly tableBelow: Id | null;
  readonly resizable: Interaction['resizable'];
  readonly scalable: Rect | null;
  readonly connectionPoints: Interaction['connectionPoints'];
  readonly split: SceneObject | undefined;
  readonly zoom: number;
}

/** Outlines, grips and guides over the objects. */
export class BoardMarks {
  /** The object on which something is about to be dropped. */
  target: Id | null = null;
  readonly #board: BoardParts;
  /** Null until objects stand at equal distances. */
  #guideLabels: GuideLabels | null = null;
  /** Null until somebody searches. */
  #hits: Hits | null = null;
  #known: { readonly causes: readonly unknown[]; readonly marks: readonly Mark[] } = {
    causes: [],
    marks: [],
  };

  constructor(board: BoardParts) {
    this.#board = board;
  }

  highlight(hits: readonly SearchHit[], current: number): void {
    if (this.#hits === null && hits.length > 0) this.#hits = new (later().Hits)();
    this.#hits?.show(hits, current);
  }

  ofGesture(guides: readonly Guide[]): readonly Mark[] {
    const { pixels, camera } = this.#board.viewport;
    const room = this.#board.interaction.roomMarks(camera.visible);
    const landings = this.#board.interaction.landingMarks;
    if (guides.length > 0 && areLaterPartsHere()) {
      this.#guideLabels ??= new (later().GuideLabels)(signOn(this.#board.overlay));
    }
    this.#guideLabels?.show(guides, this.#board.palette, (point) => shownAt(pixels, point));
    // Always the same without any, so that nothing is encoded again.
    if (guides.length + room.length + landings.length === 0) return NO_MARKS;
    return [...guideMarks(guides, camera.view.zoom), ...room, ...landings];
  }

  /** The same list as long as nothing it depends on has changed. */
  atRest(): readonly Mark[] {
    const shown = this.#shownNow();
    const causes = this.#causesOf(shown);
    if (causes.every((cause, index) => cause === this.#known.causes[index])) {
      return this.#known.marks;
    }
    const marks = this.#marksOf(shown);
    this.#known = { causes, marks };
    return marks;
  }

  #shownNow(): Shown {
    const { selection, previews, interaction, viewport, scene } = this.#board;
    const { ids, shownFocus: focus } = selection;
    const { places } = previews.announced;
    const isIdle = interaction.gesture === 'none' && !ids.some((id) => places.has(id));
    const { docking, chosenGrip, chosenCaption, chosenLine, lineBelow, splitting } = interaction;
    const offered = docking?.at === null ? docking.object : null;
    return {
      ids,
      focus,
      places,
      target: this.target ?? interaction.aimedAt ?? offered,
      dock: docking?.at ?? null,
      chosenGrip,
      chosenCaption,
      chosenLine,
      lineBelow,
      tableBelow: interaction.tableBelow,
      ...(isIdle ? gripsOf(interaction) : { resizable: null, scalable: null }),
      connectionPoints: interaction.connectionPoints.filter(({ object }) => !places.has(object)),
      split: splitting === null ? undefined : scene.get(splitting),
      zoom: viewport.camera.view.zoom,
    };
  }

  #causesOf(shown: Shown): readonly unknown[] {
    const { scene, hand, foreign, people, palette } = this.#board;
    const { target, dock, resizable, scalable, connectionPoints, split, tableBelow } = shown;
    // Only grips, connection points and a drawing depend on it.
    const dependsOnZoom =
      [resizable, scalable, tableBelow].some((taken) => taken !== null) ||
      connectionPoints.length > 0 ||
      split !== undefined;
    return [
      ...[scene.revision, hand.revision, foreign.revision, people, palette],
      ...[shown.ids, shown.focus, this.#hits?.revision, target, split?.object.id],
      ...[dock?.x, dock?.y, shown.chosenGrip, shown.chosenCaption, shown.places, resizable],
      ...[shown.chosenLine, JSON.stringify(shown.lineBelow), tableBelow],
      scalable === null ? null : Object.values(scalable).join(' '),
      dependsOnZoom ? shown.zoom : null,
      connectionPoints.map(({ object }) => object).join(' '),
    ];
  }

  #marksOf({ ids, focus, places, target, resizable, split, ...shown }: Shown): readonly Mark[] {
    const { hand, foreign, scene, people, palette } = this.#board;
    // What is shown elsewhere for now leaves no empty outline behind.
    const entryOf = (id: Id | null): SceneObject | null => {
      const isElsewhere = id === null || hand.holds(id) || foreign.covers(id) || places.has(id);
      return isElsewhere ? null : (scene.get(id) ?? null);
    };
    const found = this.#hits?.marks(scene, entryOf) ?? [];
    const others = marksOf({
      ...shown,
      selection: ids.flatMap((id) => entryOf(id) ?? []),
      focus: entryOf(focus),
      target: entryOf(target),
      resizable: entryOf(resizable?.object.id ?? null),
      line: resizable === null ? null : scene.lineGripsOf(resizable.object),
      people,
      theme: palette.theme,
      entryOf,
      surroundingsOf: (entry) => scene.surroundingsOf(entry),
    });
    const glow = split === undefined ? [] : [glowOf(scene.groupOf(split))];
    const lines = marksOfLines(scene, shown, entryOf(ids[0] ?? null), entryOf);
    return [...found, ...glow, ...lines, ...others];
  }
}

function marksOfLines(
  scene: SceneView,
  {
    chosenLine,
    lineBelow,
    tableBelow,
    zoom,
  }: Pick<Shown, 'chosenLine' | 'lineBelow' | 'tableBelow' | 'zoom'>,
  selected: SceneObject | null,
  entryOf: (id: Id | null) => SceneObject | null,
): readonly Mark[] {
  if ([chosenLine, lineBelow, tableBelow].every((part) => part === null)) return [];
  if (!areLaterPartsHere()) return [];
  const { lineMarks, orderGripMarks } = later().lineMarks;
  const { object = null, grip = null } = lineBelow ?? {};
  const table = entryOf(tableBelow);
  return [
    ...lineMarks(scene, selected, chosenLine, { entry: entryOf(object), grip }),
    ...(table === null ? [] : orderGripMarks(table, zoom, scene.surroundingsOf(table))),
  ];
}

function gripsOf({ resizable, scalable }: Interaction): Pick<Shown, 'resizable' | 'scalable'> {
  return { resizable, scalable: scalable?.rect ?? null };
}
