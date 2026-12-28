import { kinds, type BoardObject, type Id, type Point } from '@zukumi/model';
import { exampleObject } from '@zukumi/model/testing';
import type {
  EngineOptions,
  EngineSettings,
  Intent,
  ObjectTemplate,
  ToolKind,
} from '../contract.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import * as laterParts from './later-work.ts';
import { Hand } from './hand.ts';
import type { Surroundings } from './acting.ts';
import { Interaction } from './interaction.ts';
import { LaterPart } from './later-part.ts';
import { Previews } from './previews.ts';
import { Selection } from './selection.ts';
import { Viewport } from './viewport.ts';
import { templateLike } from '../assembled.ts';

import type { PressType } from './pointer-events.ts';
import { pressEvent, wheelEvent } from './test-support/events.ts';
import { TestHost } from './test-support/host.ts';
import { TestRoot } from './test-support/root.ts';

export { createTestSign, signOf, TestElement } from './test-support/elements.ts';

type ChangeableSettings = { -readonly [K in keyof EngineSettings]: EngineSettings[K] };
type SendToRoot = (type: PressType, x: number, y: number, more?: Partial<PointerEvent>) => void;

export interface TestSetUp {
  readonly interaction: Interaction;
  readonly document: TestDocument;
  readonly viewport: Viewport;
  readonly selection: Selection;
  readonly hand: Hand;
  readonly scene: Scene;
  readonly intents: Intent[];
  readonly pointed: Point[];
  readonly send: SendToRoot;
  readonly settings: ChangeableSettings;
  readonly surroundings: Surroundings;
  /** Events that the element around the canvas hears, like those of the wheel. */
  readonly sendToHost: (type: GestureType | 'wheel', given: Sent) => Event;
  readonly cursor: () => string;
}

export const connectorLook = kinds.connector.defaults();
const template: ObjectTemplate<'note'> = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'straw' },
};

/** What a tool creates as long as nobody has chosen anything. */
const usual = <K extends ToolKind>(kind: K): ObjectTemplate<K> =>
  templateLike(exampleObject(kind, 'usual'));

function createSettings(): ChangeableSettings {
  return {
    ...{ theme: 'light', reducedMotion: false, boardLanguage: 'en', hyphenate: null },
    ...{ readOnly: false, wheel: 'pan', addKey: 'control', eraser: 'whole' },
    templates: {
      note: template,
      connector: { kind: 'connector', props: connectorLook },
      ...{ text: usual('text'), shape: usual('shape'), frame: usual('frame') },
      ...{ stroke: usual('stroke'), image: usual('image'), table: usual('table') },
      ...{ card: usual('card'), kanban: usual('kanban'), sticker: usual('sticker') },
      ...{ mindmap_node: usual('mindmap_node'), link_card: usual('link_card') },
      ...{ lanes: usual('lanes'), pad: usual('pad') },
    },
    labels: { canvas: '', describe: () => '', total: () => '' },
  };
}

function createIds(): () => Id {
  let lastId = 0;
  return () => {
    lastId += 1;
    return `new-${String(lastId)}`;
  };
}

/** Keeps the intents and saves changes at once, as whoever uses the board does. */
function saveInto(document: TestDocument, scene: Scene, intents: Intent[]) {
  return (intent: Intent): void => {
    intents.push(intent);
    if (intent.type !== 'commit') return;
    const created = intent.operations.flatMap((change) => (change.op === 'create' ? change : []));
    for (const { object, kind, props } of created) document.put(testObject(object, kind, props));
    scene.refresh(created.map(({ object }) => object));
  };
}

function surroundingsOf(
  settings: ChangeableSettings,
  document: TestDocument,
  pointed: Point[],
): Surroundings {
  const nothing = (): void => undefined;
  return {
    point: (places) => {
      pointed.push(...places);
    },
    settings,
    document,
    writing: null,
    draft: null,
    selectionBounds: null,
    setDraft: nothing,
    freePlace: () => ({ x: 0, y: 0 }),
    reveal: nothing,
    showFocus: nothing,
    changed: nothing,
    settled: nothing,
  };
}

function senderTo(root: TestRoot): SendToRoot {
  return (type, x, y, more = {}) => {
    const sent = pressEvent(type, { clientX: x, clientY: y, ...more });
    if (more.timeStamp === undefined && type === 'pointermove') {
      // Nobody presses at the very moment the pointer arrives.
      Object.defineProperty(sent, 'timeStamp', { value: sent.timeStamp - 1000 });
    }
    root.send(type, sent);
  };
}

type Sent = Partial<WheelEvent> & { readonly scale?: number };
type GestureType = 'gesturechange' | 'gesturestart';

function senderToHost(host: TestHost): TestSetUp['sendToHost'] {
  return (type, given) => {
    if (type === 'wheel') {
      const turn = wheelEvent(given);
      host.send(type, turn);
      return turn;
    }
    const gesture = Object.assign(new Event(type, { cancelable: true }), given);
    host.send(type, gesture);
    return gesture;
  };
}

/** A board of 1000 by 600 pixels with one note, whose corner is in the middle of it. */
export function setUp(...others: BoardObject[]): TestSetUp {
  return setUpWith(new LaterPart(() => Promise.resolve(laterParts), laterParts), others);
}

/** The same with the code for commands arriving whenever the test says so. */
export function setUpWith(
  laterWork: LaterPart<typeof laterParts>,
  others: readonly BoardObject[],
): TestSetUp {
  const [host, root] = [new TestHost(), new TestRoot()];
  const intents: Intent[] = [];
  const pointed: Point[] = [];
  const document = new TestDocument(testObject('a', 'note'), ...others);
  const settings = createSettings();
  const isApart = (id: Id): boolean => settings.apart?.has(id) === true;
  const nothing = (): void => undefined;
  const scene = new Scene(nothing, nothing, isApart);
  const viewport = new Viewport();
  viewport.resize(1000, 600);
  const [selection, hand] = [new Selection(scene, isApart), new Hand()];
  scene.load(document);
  const surroundings = surroundingsOf(settings, document, pointed);
  const newId = createIds();
  const options: Pick<EngineOptions, 'newId' | 'onIntent'> = {
    newId,
    onIntent: saveInto(document, scene, intents),
  };
  const previews = new Previews(scene, newId);
  const parts = { scene, viewport, selection, hand, previews, laterWork };
  const interaction = new Interaction(root, options, parts, surroundings);
  interaction.listen(host, new AbortController().signal);
  return {
    ...{ interaction, document, viewport, selection, hand, scene },
    ...{ intents, pointed, settings, surroundings },
    send: senderTo(root),
    sendToHost: senderToHost(host),
    cursor: () => root.style.cursor,
  };
}
