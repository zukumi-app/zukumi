import type { Engine, EngineState, Intent } from '@zukumi/engine';
import {
  emptyTextField,
  kinds,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type PropsByKind,
} from '@zukumi/model';
import { vi } from 'vitest';
import { createRenderer } from 'vue';

export function boardObject<K extends ObjectKind>(
  kind: K,
  props: Partial<PropsByKind[K]> = {},
  { id = crypto.randomUUID() as Id, text = '' } = {},
): BoardObject {
  const content = {
    type: 'doc',
    content: [
      text === ''
        ? { type: 'paragraph' }
        : { type: 'paragraph', content: [{ type: 'text', text }] },
    ],
  };
  // Kind and properties belong together, which the compiler cannot see here.
  return {
    id,
    kind,
    props: { ...kinds[kind].defaults(), x: 0, y: 0, order: 'V00000', ...props },
    texts: { text: { ...emptyTextField(id), content } },
    createdSeq: 1,
    changedSeqs: {},
  } as unknown as BoardObject;
}

/** The same object with these texts, by field. */
export function withTexts(
  object: BoardObject,
  texts: Readonly<Record<string, string>>,
): BoardObject {
  const fields = Object.entries(texts).map(([field, text]) => [
    field,
    {
      ...emptyTextField(object.id),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    },
  ]);
  return { ...object, texts: { ...object.texts, ...Object.fromEntries(fields) } } as BoardObject;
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

const calm: EngineState = {
  tool: 'select',
  toolKept: false,
  selection: [],
  selectedBy: 'program',
  selectionBounds: null,
  canFormGrid: false,
  focus: null,
  gesture: 'none',
  view: { center: { x: 0, y: 0 }, zoom: 1 },
  contentDirection: null,
  graphics: 'ok',
};

/** Records what the page asks of the canvas and lets a test act in its place. */
export class FakeEngine {
  state: EngineState = calm;
  readonly #handlers: Handlers;
  readonly setDocument = vi.fn<Engine['setDocument']>();
  readonly invalidate = vi.fn<Engine['invalidate']>();
  readonly setDraft = vi.fn<Engine['setDraft']>();
  readonly setPreview = vi.fn<Engine['setPreview']>();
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
  readonly formGrid = vi.fn<Engine['formGrid']>(() => null);
  readonly arrangeAsGrid = vi.fn<Engine['arrangeAsGrid']>(() => ({ objects: [], operations: [] }));
  readonly dropTargetAt = vi.fn<Engine['dropTargetAt']>((at) => ({ object: null, at }));
  readonly markTarget = vi.fn<Engine['markTarget']>();
  readonly nextNotePlace = vi.fn<Engine['nextNotePlace']>(() => ({ x: 0, y: 0 }));
  readonly freePlace = vi.fn<Engine['freePlace']>(() => ({ x: 0, y: 0 }));
  readonly freePlaceForFrames = vi.fn<Engine['freePlaceForFrames']>(() => ({ x: 0, y: 0 }));
  readonly sizeOf = vi.fn<Engine['sizeOf']>(() => ({ width: 200, height: 200 }));
  readonly gridPlaces = vi.fn<Engine['gridPlaces']>(() => []);
  readonly attachMinimap = vi.fn<Engine['attachMinimap']>(() => () => undefined);
  readonly bounds = vi.fn<Engine['bounds']>(() => null);
  readonly badgeReach = vi.fn<Engine['badgeReach']>(() => 0);
  readonly tableGrid = vi.fn<Engine['tableGrid']>(() => null);
  readonly cardsTop = vi.fn<Engine['cardsTop']>(() => null);
  readonly middleOf = vi.fn<Engine['middleOf']>(() => null);
  readonly beginWriting = vi.fn<Engine['beginWriting']>();
  readonly focus = vi.fn<Engine['focus']>();
  readonly destroy = vi.fn<Engine['destroy']>();
  readonly camera = {
    view: calm.view,
    jumpTo: vi.fn<Engine['camera']['jumpTo']>((view) => {
      this.camera.view = view;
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

/** Runs a composable in a component without a page, so that it hears of mounting and unmounting. */
export function mountSetup<T>(setup: () => T): { result: T; unmount: () => void } {
  const { createApp } = createRenderer({
    createComment: () => ({}),
    insert: () => undefined,
    remove: () => undefined,
    parentNode: () => null,
    nextSibling: () => null,
  } as never);
  let result: { readonly value: T } | null = null;
  const app = createApp({
    setup() {
      result = { value: setup() };
      return () => null;
    },
  });
  app.mount({} as never);
  if (result === null) throw new Error('The component was not set up');
  return {
    result: (result as { readonly value: T }).value,
    unmount: () => {
      app.unmount();
    },
  };
}
