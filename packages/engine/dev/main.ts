import { emptyTextField, type BoardObject, type Id, type PresentPerson } from '@zukumi/model';
import {
  createEngine,
  loadHyphenate,
  type EngineLabels,
  type EngineState,
  type Intent,
  type ObjectTemplate,
} from '../src/index.ts';
import { LocalDocument, richText } from './local-document.ts';
import { connectedBoard, crowdedBoard, referenceBoard } from './reference.ts';
import { specimenBoard, specimenFigures, specimenNames } from './specimens.ts';
import { sampleBoard } from './sample.ts';
import { templates } from './templates.ts';

/** Tries the engine without server and interface. Texts here are for developers only. */
const board = find('#board', HTMLElement);
const bar = find('#bar', HTMLElement);
const output = find('#state', HTMLElement);
const writer = find('#writer', HTMLTextAreaElement);

const parameters = new URLSearchParams(location.search);
let current = new LocalDocument();
let state: EngineState | null = null;
let written: { object: BoardObject; field: string; draft: boolean } | null = null;

const labels: EngineLabels = {
  canvas: 'Board',
  describe: ({ kind, texts }) =>
    `${kind}: ${(texts['text']?.content.content ?? [])
      .flatMap(({ content }) => (content ?? []).map(({ text }) => text))
      .join(' ')}`,
  total: (count) => `${String(count)} objects`,
};
const engine = createEngine({
  host: board,
  loadMedia: samplePicture,
  theme: parameters.get('theme') === 'dark' ? 'dark' : 'light',
  reducedMotion: parameters.has('reduced'),
  wheel: parameters.get('wheel') === 'zoom' ? 'zoom' : 'pan',
  addKey: navigator.userAgent.includes('Mac') ? 'meta' : 'control',
  notePaper: parameters.get('paper') === 'raised' ? 'raised' : 'flat',
  eraser: 'whole',
  readOnly: parameters.has('readonly'),
  boardLanguage: 'de',
  hyphenate: null,
  templates,
  labels,
  newId: () => crypto.randomUUID(),
  onIntent,
  onState(next) {
    state = next;
    output.textContent = `${next.tool} · ${next.gesture} · ${String(next.selection.length)} selected · ${String(Math.round(next.view.zoom * 100))} %`;
  },
});

function onIntent(intent: Intent): void {
  if (intent.type === 'commit') {
    engine.invalidate(current.apply(intent.operations));
  } else if (intent.type === 'write') {
    written = intent;
    if (intent.draft) engine.setDraft(intent.object);
    writer.value = plain(intent.object, intent.field);
    setTimeout(() => {
      writer.focus();
    });
  } else if (intent.type === 'stop_writing') {
    stopWriting();
  }
}

function plain({ texts }: BoardObject, field: string): string {
  const paragraphs = texts[field]?.content.content ?? [];
  return paragraphs
    .map(({ content }) => (content ?? []).map(({ text }) => text).join(''))
    .join('\n');
}

function stopWriting(): void {
  written = null;
  engine.setDraft(null);
  writer.blur();
}

writer.addEventListener('input', () => {
  if (written === null) return;
  const { object, field, draft } = written;
  if (draft && current.get(object.id) === undefined) {
    current.put({ ...object, texts: { [field]: emptyTextField(object.id) } });
    engine.setDraft(null);
  }
  current.write(object.id, field, richText(writer.value));
  engine.invalidate(new Set([object.id]));
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (written !== null) stopWriting();
    else engine.run({ type: 'cancel' });
    return;
  }
  if (document.activeElement === writer) return;
  if (event.key === 'Tab') engine.run({ type: event.shiftKey ? 'focus_previous' : 'focus_next' });
  else if (event.key === 'Delete' || event.key === 'Backspace') engine.run({ type: 'delete' });
  else if (event.key === ' ') engine.run({ type: 'hold_hand', on: true });
  else return;
  event.preventDefault();
});
window.addEventListener('keyup', (event) => {
  if (event.key === ' ') engine.run({ type: 'hold_hand', on: false });
});

function load(count: number): void {
  current = new LocalDocument(sampleBoard(count));
  engine.setDocument(current);
  engine.camera.show('all');
}

function find<Kind extends HTMLElement>(selector: string, kind: new () => Kind): Kind {
  const element = document.querySelector(selector);
  if (!(element instanceof kind)) throw new Error('The page is incomplete.');
  return element;
}

function addButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.textContent = label;
  button.addEventListener('click', onClick);
  bar.append(button);
  return button;
}

/** A drag that leaves the button takes a new object along. */
function dragsOut(button: HTMLButtonElement, template: ObjectTemplate): void {
  let from: PointerEvent | null = null;
  button.addEventListener('pointerdown', (event) => {
    from = event;
    // A fast pointer has left the button before it moves for the first time.
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', (event) => {
    if (from === null) return;
    if (Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) < 5) return;
    from = null;
    engine.beginPlacing(template, event);
  });
  button.addEventListener('pointerup', () => {
    from = null;
  });
}

const tools = ['select', 'hand', 'note', 'text', 'shape', 'connector', 'frame'] as const;
for (const tool of tools) {
  const button = addButton(tool, () => {
    engine.setTool(tool, false);
  });
  if (tool !== 'select' && tool !== 'hand') dragsOut(button, templates[tool]);
}
for (const count of [30, 1000, 5000, 10_000]) {
  addButton(String(count), () => {
    load(count);
  });
}
addButton('light', () => {
  engine.update({ theme: 'light' });
});
addButton('dark', () => {
  engine.update({ theme: 'dark' });
});
for (const notePaper of ['flat', 'raised'] as const) {
  addButton(notePaper, () => {
    engine.update({ notePaper });
  });
}

/** Entry for scripts that measure or take pictures. */
export interface Playground {
  readonly engine: typeof engine;
  readonly load: (count: number) => void;
  readonly loadObjects: (objects: readonly BoardObject[]) => void;
  /** The board of the quality requirements: 5,000 objects of all kinds, or a multiple. */
  readonly loadReference: (count: number) => void;
  /** 500 connectors with right angles. */
  readonly loadConnected: () => void;
  /** The reference board with 50 connectors at one shape. Returns this shape. */
  readonly loadCrowded: () => Id;
  /** Every kind of object with what makes it look different. Returns the height of the board. */
  readonly loadSpecimens: () => number;
  readonly state: () => EngineState | null;
  readonly document: () => LocalDocument;
  readonly setPeople: (people: PresentPerson[]) => void;
  readonly ids: () => Id[];
}

declare global {
  interface Window {
    playground: Playground;
  }
}

/** The same picture for every image, but every one with its own texture. */
async function samplePicture(): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(800, 600);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('The browser cannot draw.');
  const sky = context.createLinearGradient(0, 0, 800, 600);
  sky.addColorStop(0, '#8fb8d0');
  sky.addColorStop(1, '#e6c98f');
  context.fillStyle = sky;
  context.fillRect(0, 0, 800, 600);
  return createImageBitmap(canvas);
}

function loadObjects(objects: readonly BoardObject[]): void {
  current = new LocalDocument(objects);
  engine.setDocument(current);
}

window.playground = {
  engine,
  load,
  loadObjects,
  loadReference(count) {
    loadObjects(referenceBoard(count));
  },
  loadConnected() {
    loadObjects(connectedBoard());
  },
  loadCrowded() {
    const { objects, hub } = crowdedBoard();
    loadObjects(objects);
    return hub;
  },
  loadSpecimens() {
    const { objects, height } = specimenBoard();
    engine.update({
      authors: { display: 'always', names: specimenNames },
      figures: specimenFigures,
      labels: { ...labels, personName: (account) => specimenNames.get(account) ?? null },
    });
    loadObjects(objects);
    return height;
  },
  state: () => state,
  document: () => current,
  setPeople: (people) => {
    engine.setPeople(people);
  },
  ids: () => [...current.ids()],
};

const resized = new ResizeObserver(() => {
  engine.setObstacles(parameters.has('bare') ? [] : [bar.getBoundingClientRect()]);
});
resized.observe(bar);
document.body.classList.toggle('bare', parameters.has('bare'));
load(Number(parameters.get('count') ?? 30));
engine.update({ hyphenate: await loadHyphenate('de') });
