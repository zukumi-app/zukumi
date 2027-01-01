import { limits, type Id, type Point } from '@zukumi/model';
import { clamp, rounded } from '../geometry.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { LayerStack } from './layers.ts';
import { listedNames, NameTag, type NamedPeople, type NamedPerson } from './name-tag.ts';
import type { Overview } from './overview.ts';
import { directionOfContent, type Reports } from './reports.ts';
import { signOn } from './sign.ts';
import { shownAt } from './viewport.ts';
import type { Writing } from './writing.ts';
import type { BoardParts } from './board-parts.ts';
import type { BoardMarks } from './board-marks.ts';
import type { BoardMirror } from './board-mirror.ts';
import type { BoardSigns } from './board-signs.ts';
import type { BoardTexts } from './board-texts.ts';

/** Milliseconds per frame for laying out and for drawing texts, at rest and while something moves. */
const TEXT_BUDGET = 4;
const TEXT_BUDGET_IN_MOTION = 1;
/** The same for finding ways around obstacles. Until then a connector runs straight. */
const ROUTE_BUDGET = 3;
/** The same for laying out texts anew because of another font or screen. */
const RENEWING_BUDGET = 12;
const RENEWING_BUDGET_IN_MOTION = 4;
/** A longer gap means that nothing was drawn meanwhile, not that much time has passed. */
const LONGEST_FRAME = 50;

interface Painters {
  readonly texts: BoardTexts;
  readonly signs: BoardSigns;
  readonly marks: BoardMarks;
  readonly mirror: BoardMirror;
}

/** Draws the board, once for each picture of the screen and only if something has changed. */
export class BoardPicture {
  writing: Writing | null = null;
  overview: Overview | null = null;
  /** Whether the next picture is left out, so that the time for it does not come on top. */
  isHeldUp = false;
  readonly #board: BoardParts;
  readonly #painters: Painters;
  readonly #reports: Reports;
  readonly #layers = new LayerStack();
  /** Never two in a row, as such changes can come faster than pictures. */
  #hasLeftOut = false;
  readonly #nameTag: NameTag;
  #lastFrame = 0;

  constructor(board: BoardParts, painters: Painters, reports: Reports) {
    this.#board = board;
    this.#painters = painters;
    this.#reports = reports;
    this.#nameTag = new NameTag(signOn(board.overlay));
  }

  /** Once for each picture of the screen. */
  next(time: number): void {
    this.#hasLeftOut = this.isHeldUp && !this.#hasLeftOut;
    this.isHeldUp = false;
    this.#catchUp();
    if (!this.#hasLeftOut) {
      this.draw(time);
      return;
    }
    // Signs of people that have just arrived would stand in the corner until then.
    this.#painters.signs.show(0, time);
    this.#board.request();
  }

  destroy(): void {
    this.overview?.destroy();
  }

  #catchUp(): void {
    this.#board.scene.catchUp();
    for (const act of this.#board.whenCaughtUp.splice(0)) act();
  }

  draw(now: number): void {
    const { interaction, foreign, viewport, scene, people, palette } = this.#board;
    const { texts, signs, mirror } = this.#painters;
    const elapsed = clamp(now - this.#lastFrame, 0, LONGEST_FRAME);
    this.#lastFrame = now;
    interaction.wait(now);
    // Nothing slips away below a text or a hand.
    if (this.written !== null) viewport.camera.arrive();
    const isGoingElsewhere = !interaction.isActive && viewport.camera.advance(now);
    viewport.watchZoom();
    const isInMotion = [
      isGoingElsewhere,
      interaction.panAtEdge(elapsed),
      foreign.advance(elapsed, now),
    ].includes(true);
    const isBusy = isInMotion || interaction.isActive || !viewport.isZoomSettled;
    const budget = isBusy ? TEXT_BUDGET_IN_MOTION : TEXT_BUDGET;
    texts.followPointed();
    this.#showHint();
    scene.setZoom(viewport.camera.view.zoom);
    const isRouting = scene.route(ROUTE_BUDGET);
    const isRenewing = scene.renewTexts(
      isBusy ? RENEWING_BUDGET_IN_MOTION : RENEWING_BUDGET,
      viewport.camera.visible,
    );
    const visible = scene.within(viewport.camera.visible);
    const isLayingOut = texts.layOut(visible, budget);
    const isTextWaiting = this.#paint(budget);
    const isGliding = signs.show(elapsed, now);
    this.#showName();
    this.writing?.follow();
    this.overview?.draw(people, palette);
    this.report(visible);
    mirror.schedule();
    const isUnfinished = [
      ...[isInMotion, isRouting, isRenewing, isLayingOut, isTextWaiting, isGliding],
      ...[!viewport.isZoomSettled, interaction.isWaiting],
    ].includes(true);
    if (isUnfinished) this.#board.request();
  }

  /** Returns whether some visible texts still have to be drawn sharply. */
  #paint(textBudget: number): boolean {
    const { interaction, graphics, viewport, palette, scene, hand, foreign } = this.#board;
    const { previews, settings } = this.#board;
    const { marks } = this.#painters;
    const { waiting } = interaction;
    const { held } = hand;
    return graphics.paint({
      view: viewport.pixels,
      palette,
      layers: this.#layers.arrange({
        scene,
        held: held === null ? null : { ...held, offset: interaction.carriedBy },
        foreign: foreign.shown,
        expanded: this.#expanded,
        marks: marks.atRest(),
        marquee: interaction.marquee,
        guides: marks.ofGesture(waiting?.guides ?? interaction.guides),
        ghost:
          waiting === null ? null : { group: previews.ghostOf(waiting.template), at: waiting.at },
        announced: previews.announced,
        motionRevision: `${String(hand.revision)} ${String(foreign.revision)}`,
      }),
      paper: settings.notePaper ?? 'flat',
      sharpen: viewport.isZoomSettled,
      textBudget,
    });
  }

  /** The object a person writes in, unless the field still waits. */
  get written(): Id | null {
    return this.writing === null || this.writing.isWaiting ? null : this.writing.object;
  }

  /** The object under the pointer or in focus, if it hides a part of its text, or the pad to take from. */
  get #expanded(): SceneObject | null {
    const id = this.#board.interaction.hovered ?? this.#board.selection.shownFocus;
    const entry = id === null ? undefined : this.#board.scene.get(id);
    if (entry === undefined || id === null || this.#isBusyWith(id)) return null;
    // A longer sheet would push the name away that the person is about to press.
    if (this.#board.interaction.isOverAssignee) return null;
    return this.#offersNote || this.#board.scene.hidesText(entry) ? entry : null;
  }

  #isBusyWith(id: Id): boolean {
    const { interaction, hand } = this.#board;
    return interaction.isActive || this.written === id || hand.holds(id);
  }

  get #offersNote(): boolean {
    return this.#board.interaction.padBelow !== null;
  }

  /** A pad has no words. */
  #showHint(): void {
    const { settings, root } = this.#board;
    const hint = this.#offersNote ? (settings.labels.takeNote?.() ?? '') : '';
    if (root.title !== hint) root.title = hint;
  }

  /** A circle has no room for a name. */
  #showName(): void {
    const { interaction, palette, viewport } = this.#board;
    const { named } = interaction;
    const isBusy = named === null || this.#isBusyWith(named.object);
    this.#nameTag.show(isBusy ? null : this.#nameOn(named), palette.theme, viewport.camera.size);
  }

  /** At the middle of the circles of these people, or of all circles of the object. */
  #nameOn({ object, people }: NamedPeople): NamedPerson | null {
    const { scene, settings, viewport } = this.#board;
    const entry = scene.get(object);
    const all = entry === undefined ? [] : scene.assigneesOn(entry);
    const circles = people === null ? all : all.filter((each) => each.people[0] === people[0]);
    const names = circles
      .flatMap((each) => each.people)
      .flatMap((person) => settings.labels.fullName?.(person) ?? []);
    const [first, last] = [circles.at(0), circles.at(-1)];
    if (first === undefined || last === undefined || names.length === 0) return null;
    const center = {
      x: (first.center.x + last.center.x) / 2,
      y: (first.center.y + last.center.y) / 2,
    };
    const { x, y } = shownAt(viewport.pixels, center);
    return {
      parts: listedNames(names, settings.boardLanguage),
      at: { x, y },
      radius: first.radius * viewport.camera.view.zoom,
      isBelow: people === null,
    };
  }

  report(visible: readonly SceneObject[]): void {
    const { viewport, selection, interaction, scene, graphics } = this.#board;
    const { camera } = viewport;
    const { tool, toolKept, hoverPoint, gesture } = interaction;
    this.#reports.presence(
      hoverPoint === null ? null : camera.toBoard(hoverPoint),
      this.#carried,
      gesture === 'laser',
    );
    this.#reports.state({
      tool,
      toolKept,
      selection: selection.ids,
      selectedBy: selection.by,
      selectionBounds: this.#board.selectionBounds,
      canFormGrid: interaction.canFormGrid,
      focus: selection.focus,
      chosenCaption: interaction.chosenCaption,
      chosenLine: interaction.chosenLine,
      gesture,
      view: camera.view,
      goal: camera.goal,
      contentDirection:
        visible.length > 0 ? null : directionOfContent(camera.view.center, scene.layers),
      graphics: graphics.status,
      webGpu: graphics.webGpu,
    });
  }

  /** Others only see objects move that will not be where they are now. */
  get #carried(): { objects: readonly Id[]; by: Point } | null {
    const { hand, previews, selection } = this.#board;
    const { held } = hand;
    if (held?.copies !== false || previews.offered !== null) return null;
    const { x, y } = hand.offset;
    // Of many pushed aside others only see the result, instead of a part of them on the move.
    const pushed = held.objects.size > limits.presenceObjects ? [] : [...held.objects];
    return {
      objects: held.isPushed ? pushed : selection.ids,
      by: { x: rounded(x), y: rounded(y) },
    };
  }
}
