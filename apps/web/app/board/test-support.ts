import type { Engine, EngineState, Intent } from '@zukumi/engine';
import {
  type AnyObjectOf,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type PropsByKind,
  type Ranked,
  type TextField,
  applyEntry,
} from '@zukumi/model';
import { exampleObject, exampleText } from '@zukumi/model/testing';
import { vi } from 'vitest';
import { createRenderer, type EffectScope, type RendererOptions } from 'vue';

export function boardObject<K extends ObjectKind>(
  kind: K,
  props: Partial<PropsByKind[K]> = {},
  { id = crypto.randomUUID(), text = '' }: { id?: Id; text?: string } = {},
): AnyObjectOf<K> {
  return exampleObject(kind, id, props, { text: exampleText(id, text) });
}

/** Properties of an object that these people take care of, in this order. */
export function inCharge(...people: readonly Id[]): Record<`assignees/${string}`, Ranked> {
  return Object.fromEntries(
    people.map((id, index) => [`assignees/${id}`, { rank: `V0000${String(index)}` }]),
  );
}

/** The same object with these texts, by field. */
export function withTexts<Whole extends BoardObject>(
  object: Whole,
  texts: Readonly<Record<string, string>>,
): Whole {
  const fields = Object.entries(texts).map(([field, text]): [string, TextField] => [
    field,
    exampleText(object.id, text),
  ]);
  return { ...object, texts: { ...object.texts, ...Object.fromEntries(fields) } };
}

/** The object once the server has saved these properties. */
export function savedWith(object: BoardObject, props: Record<string, unknown>): BoardObject {
  const change = { op: 'set' as const, object: object.id, props, previous: 0 };
  const { objects } = applyEntry(
    { epoch: '', seq: 0, objects: new Map([[object.id, object]]) },
    { seq: 1, transaction: '', operations: [change] },
  );
  return objects.get(object.id) ?? object;
}

/** A board with these objects. */
export function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

interface Handlers {
  onIntent: (intent: Intent) => void;
  onState: (state: EngineState) => void;
}

/** Of a canvas on which nothing happens. */
export const calm: EngineState = {
  tool: 'select',
  toolKept: false,
  selection: [],
  selectedBy: 'program',
  selectionBounds: null,
  canFormGrid: false,
  focus: null,
  gesture: 'none',
  view: { center: { x: 0, y: 0 }, zoom: 1 },
  goal: { center: { x: 0, y: 0 }, zoom: 1 },
  contentDirection: null,
  graphics: 'ok',
  webGpu: 'off',
};

/** Records what the page asks of the canvas and lets a test act in its place. */
export class FakeEngine {
  state: EngineState = calm;
  readonly #handlers: Handlers;
  readonly setDocument = vi.fn<Engine['setDocument']>();
  readonly invalidate = vi.fn<Engine['invalidate']>();
  readonly setDraft = vi.fn<Engine['setDraft']>();
  readonly setPreview = vi.fn<Engine['setPreview']>();
  readonly tryOut = vi.fn<Engine['tryOut']>();
  readonly update = vi.fn<Engine['update']>();
  readonly setPeople = vi.fn<Engine['setPeople']>();
  readonly setPins = vi.fn<Engine['setPins']>();
  readonly setBadges = vi.fn<Engine['setBadges']>();
  readonly highlight = vi.fn<Engine['highlight']>();
  readonly readingOrder = vi.fn<Engine['readingOrder']>(() => []);
  readonly setObstacles = vi.fn<Engine['setObstacles']>();
  readonly setTool = vi.fn<Engine['setTool']>();
  readonly select = vi.fn<Engine['select']>((selection) => {
    this.show({ selection, selectedBy: 'program' });
  });
  readonly run = vi.fn<Engine['run']>();
  readonly beginPlacing = vi.fn<Engine['beginPlacing']>();
  readonly startConnecting = vi.fn<Engine['startConnecting']>();
  readonly makeRoom = vi.fn<Engine['makeRoom']>();
  readonly afterLoading = vi.fn<Engine['afterLoading']>();
  readonly formGrid = vi.fn<Engine['formGrid']>(() => null);
  readonly arrangeAsGrid = vi.fn<Engine['arrangeAsGrid']>(() => ({ objects: [], operations: [] }));
  readonly dropTargetAt = vi.fn<Engine['dropTargetAt']>((at) => ({ object: null, at }));
  readonly markTarget = vi.fn<Engine['markTarget']>();
  readonly nextNotePlace = vi.fn<Engine['nextNotePlace']>(() => ({ x: 0, y: 0 }));
  readonly freePlace = vi.fn<Engine['freePlace']>(() => ({ x: 0, y: 0 }));
  readonly freePlaceForFrames = vi.fn<Engine['freePlaceForFrames']>(() => ({ x: 0, y: 0 }));
  readonly sizeOf = vi.fn<Engine['sizeOf']>(() => ({ width: 200, height: 200 }));
  readonly fontSizeOf = vi.fn<Engine['fontSizeOf']>(() => null);
  readonly gridPlaces = vi.fn<Engine['gridPlaces']>(() => []);
  readonly attachMinimap = vi.fn<Engine['attachMinimap']>(() => () => undefined);
  readonly bounds = vi.fn<Engine['bounds']>(() => null);
  readonly badgeReach = vi.fn<Engine['badgeReach']>(() => 0);
  readonly tableGrid = vi.fn<Engine['tableGrid']>(() => null);
  readonly cardsTop = vi.fn<Engine['cardsTop']>(() => null);
  readonly lineAreas = vi.fn<Engine['lineAreas']>(() => null);
  readonly isFreeBeside = vi.fn<Engine['isFreeBeside']>(() => true);
  readonly beginWriting = vi.fn<Engine['beginWriting']>();
  readonly focus = vi.fn<Engine['focus']>();
  readonly destroy = vi.fn<Engine['destroy']>();
  readonly camera = {
    view: calm.view,
    jumpTo: vi.fn<Engine['camera']['jumpTo']>((view) => {
      this.camera.view = view;
    }),
    glideTo: vi.fn<Engine['camera']['glideTo']>((view) => {
      this.camera.view = view;
    }),
    atOnce: vi.fn<Engine['camera']['atOnce']>((move) => {
      move();
    }),
    zoomBy: vi.fn<Engine['camera']['zoomBy']>(),
    resetZoom: vi.fn<Engine['camera']['resetZoom']>(),
    show: vi.fn<Engine['camera']['show']>(),
    ensureVisible: vi.fn<Engine['camera']['ensureVisible']>(),
    include: vi.fn<Engine['camera']['include']>(),
    fill: vi.fn<Engine['camera']['fill']>(),
    showHit: vi.fn<Engine['camera']['showHit']>(),
  };

  constructor(handlers: Handlers) {
    this.#handlers = handlers;
  }

  intend(intent: Intent): void {
    this.#handlers.onIntent(intent);
  }

  show(change: Partial<EngineState>): void {
    this.state = { ...this.state, ...change };
    this.#handlers.onState(this.state);
  }
}

/** A page that shows nothing. */
export const emptyPage: RendererOptions<object, object> = {
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  patchProp: () => undefined,
  insert: () => undefined,
  remove: () => undefined,
  setText: () => undefined,
  setElementText: () => undefined,
  parentNode: () => null,
  nextSibling: () => null,
};

/** Runs a composable in a component without a page, so that it hears of mounting and unmounting. */
export function mountSetup<T>(setup: () => T): { result: T; unmount: () => void } {
  const { createApp } = createRenderer(emptyPage);
  const mounted: { result: { readonly value: T } | null } = { result: null };
  const app = createApp({
    setup() {
      mounted.result = { value: setup() };
      return () => null;
    },
  });
  app.mount({});
  const { result } = mounted;
  if (result === null) throw new Error('The component was not set up');
  return {
    result: result.value,
    unmount: () => {
      app.unmount();
    },
  };
}

/** Runs a composable in a scope that a test can stop. */
export function runIn<T>(scope: EffectScope, setup: () => T): T {
  const held = scope.run(() => ({ value: setup() }));
  if (held === undefined) throw new Error('The scope has already ended');
  return held.value;
}
