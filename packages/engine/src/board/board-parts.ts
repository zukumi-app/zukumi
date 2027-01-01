import type {
  BoardObject,
  DocumentView,
  Id,
  ObjectKind,
  Operation,
  Point,
  PresentPerson,
  Rect,
} from '@zukumi/model';
import type { EngineOptions, EngineSettings } from '../contract.ts';
import { moved } from '../geometry.ts';
import { Graphics } from '../render/graphics.ts';
import { createStage } from '../render/stage.ts';
import { createPalette, type Palette } from '../render/palette.ts';
import { OpenScene, type SceneView } from '../scene/open-scene.ts';
import { Scene } from '../scene/scene.ts';
import { createElement } from './elements.ts';
import { Frames } from './frames.ts';
import { signOn } from './sign.ts';
import { Hand } from './hand.ts';
import type { Surroundings } from './acting.ts';
import { Interaction } from './interaction.ts';
import { Mirror } from './mirror.ts';
import { ForeignMoves } from './others.ts';
import { Previews } from './previews.ts';
import { Selection } from './selection.ts';
import { LaterPart } from './later-part.ts';
import { loadLaterWork } from './load-later-work.ts';
import { Viewport } from './viewport.ts';

export interface BoardHooks {
  readonly surroundings: Surroundings;
  /** The next picture is due. */
  readonly draw: (time: number) => void;
  /** There are objects of a kind that is still to be loaded. */
  readonly showMissing: () => void;
}

const NOWHERE: Point = { x: 0, y: 0 };
const FILLING = 'position:absolute;inset:0;overflow:hidden;';

/** What everything on a board works with. */
export class BoardParts {
  settings: EngineSettings;
  palette: Palette;
  document: DocumentView = { size: 0, get: () => undefined, ids: () => [] };
  people: readonly PresentPerson[] = [];
  draft: BoardObject | null = null;
  /** What waits for the scene to catch up with a large change. */
  readonly whenCaughtUp: (() => void)[] = [];
  readonly host: HTMLElement;
  readonly window: Window;
  readonly root: HTMLElement;
  readonly probe: HTMLElement;
  /** Signs of people and objects over the board, out of reach of the pointer. */
  readonly overlay: HTMLElement;
  readonly graphics: Graphics;
  readonly mirror: Mirror;
  readonly laterWork = new LaterPart(loadLaterWork);
  readonly scene: Scene;
  readonly viewport = new Viewport();
  /** Without what only this person sees. */
  readonly openScene: OpenScene;
  readonly selection: Selection;
  readonly hand = new Hand();
  readonly foreign = new ForeignMoves();
  readonly previews: Previews;
  readonly interaction: Interaction;
  readonly stop = new AbortController();
  /** Something looks different now. */
  readonly request: () => void;
  readonly #options: Pick<EngineOptions, 'load'>;

  constructor(options: EngineOptions, { surroundings, draw, showMissing }: BoardHooks) {
    const { host } = options;
    const window = host.ownerDocument.defaultView;
    if (window === null) throw new Error('The host has to be in a window.');
    this.settings = options;
    this.#options = options;
    this.host = host;
    this.window = window;
    const frames = new Frames(this.stop.signal, draw);
    this.request = () => {
      frames.request();
    };
    this.palette = createPalette(options.theme);
    const isApart = (id: Id): boolean => this.settings.apart?.has(id) === true;
    this.scene = new Scene(reportError, showMissing, isApart);
    this.openScene = new OpenScene(this.scene, () => this.settings.apart ?? null);
    this.selection = new Selection(this.scene, isApart);
    this.previews = new Previews(this.scene, () => options.newId());

    this.root = createElement(
      host.ownerDocument,
      `${FILLING}outline:none;touch-action:none;user-select:none;-webkit-user-select:none;`,
      { role: 'application', tabindex: '0' },
    );
    this.probe = createElement(
      host.ownerDocument,
      'position:absolute;width:0;height:0;visibility:hidden;',
      { 'aria-hidden': 'true' },
    );
    host.append(this.root, this.probe);
    this.graphics = new Graphics(createStage(this.root), options.loadMedia, this.request);
    this.mirror = new Mirror(signOn(this.root), (id) => {
      if (id === this.selection.focus) return;
      this.selection.follow(id);
      surroundings.reveal(id);
      this.request();
    });
    this.overlay = createElement(host.ownerDocument, `${FILLING}pointer-events:none;`, {
      'aria-hidden': 'true',
    });
    this.root.append(this.overlay);
    this.interaction = new Interaction(this.root, options, this, surroundings);
  }

  load<Part>(load: () => Promise<Part>): Promise<Part> {
    return this.#options.load?.(load) ?? load();
  }

  readonly tryOut = (operations: readonly Operation[]): void => {
    this.previews.tryOut(operations, this.document);
    this.request();
  };

  /** What a new object of the kind may depend on. */
  sceneFor(kind: ObjectKind | undefined): SceneView {
    const isOwn = kind === 'note' && this.settings.apart?.takesNotes === true;
    return isOwn ? this.scene : this.openScene;
  }

  /** How far an object is shown away from its place in the document. */
  offsetOf(id: Id): Point {
    if (this.hand.holds(id)) return this.interaction.carriedBy;
    return this.foreign.shown.find(({ objects }) => objects.has(id))?.offset ?? NOWHERE;
  }

  shownRect(id: Id): Rect | null {
    const rect = this.scene.get(id)?.rect;
    return rect === undefined ? null : moved(rect, this.offsetOf(id));
  }

  get selectionBounds(): Rect | null {
    const { carriedBy, selected } = this.interaction;
    const rect = selected.bounds(this.hand.held, carriedBy, this.foreign.shown);
    return rect === null ? null : this.viewport.rectToScreen(rect);
  }
}
