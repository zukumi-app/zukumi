import { kinds, type BoardObject, type Id, type Point } from '@zukumi/model';
import type { EngineSettings, Intent, ObjectTemplate } from '../contract.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import * as laterParts from './later-work.ts';
import { Hand } from './hand.ts';
import { Interaction, type Surroundings } from './interaction.ts';
import { LaterPart } from './later-part.ts';
import { Previews } from './previews.ts';
import { Selection } from './selection.ts';
import { Viewport } from './viewport.ts';

/** Only what is read of the elements, so that no browser is needed. */
function createElement(): HTMLElement {
  return Object.assign(new EventTarget(), {
    ownerDocument: new EventTarget(),
    style: { cursor: '' },
    clientHeight: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => undefined,
    getAttribute: () => null,
  }) as unknown as HTMLElement;
}

export const connectorLook = kinds.connector.defaults();
const template: ObjectTemplate<'note'> = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'straw' },
};

/** A board of 1000 by 600 pixels with one note, whose corner is in the middle of it. */
export function setUp(...others: BoardObject[]) {
  const [host, root] = [createElement(), createElement()];
  const intents: Intent[] = [];
  const pointed: Point[] = [];
  const document = new TestDocument(testObject('a', 'note'), ...others);
  const isApart = (id: Id): boolean => settings.apart?.has(id) === true;
  const scene = new Scene(
    () => undefined,
    () => undefined,
    isApart,
  );
  const viewport = new Viewport();
  viewport.resize(1000, 600);
  const [selection, hand] = [new Selection(scene, isApart), new Hand()];
  let lastId = 0;
  const newId = (): Id => {
    lastId += 1;
    return `new-${String(lastId)}`;
  };
  // The templates of the other kinds are not needed here.
  const settings = {
    readOnly: false,
    wheel: 'pan',
    addKey: 'control',
    templates: {
      note: template,
      text: { kind: 'text', props: kinds.text.defaults() },
      connector: { kind: 'connector', props: connectorLook },
      frame: { kind: 'frame', props: kinds.frame.defaults() },
      stroke: { kind: 'stroke', props: kinds.stroke.defaults() },
      card: { kind: 'card', props: kinds.card.defaults() },
    },
    eraser: 'whole',
  } as unknown as { -readonly [K in keyof EngineSettings]: EngineSettings[K] };
  scene.load(document);
  const surroundings: Surroundings = {
    point: (places) => pointed.push(...places),
    settings,
    document,
    writing: null,
    draft: null,
    selectionBounds: null,
    setDraft: () => undefined,
    freePlace: () => ({ x: 0, y: 0 }),
    reveal: () => undefined,
    showFocus: () => undefined,
    changed: () => undefined,
    settled: () => undefined,
  };
  const laterWork = new LaterPart(() => Promise.resolve(laterParts), laterParts);
  const interaction = new Interaction(
    root,
    {
      newId,
      onIntent(intent) {
        intents.push(intent);
        // Whoever uses the board saves changes at once.
        if (intent.type !== 'commit') return;
        const created = intent.operations.flatMap((change) =>
          change.op === 'create' ? change : [],
        );
        for (const { object, kind, props } of created)
          document.put(testObject(object, kind, props));
        scene.refresh(created.map(({ object }) => object));
      },
    },
    { scene, viewport, selection, hand, previews: new Previews(scene, newId), laterWork },
    surroundings,
  );
  interaction.listen(host, new AbortController().signal);

  const send = (
    type: string,
    x: number,
    y: number,
    { timeStamp, ...others }: Partial<PointerEvent> = {},
  ): void => {
    const keys = { shiftKey: false, ctrlKey: false, metaKey: false };
    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y };
    const sent = Object.assign(new Event(type), keys, pointer, others);
    // Nobody presses at the very moment the pointer arrives.
    const arrived = type === 'pointermove' ? sent.timeStamp - 1000 : sent.timeStamp;
    Object.defineProperty(sent, 'timeStamp', { value: timeStamp ?? arrived });
    root.dispatchEvent(sent);
  };
  return {
    interaction,
    document,
    viewport,
    selection,
    hand,
    scene,
    intents,
    pointed,
    send,
    settings,
    surroundings,
    /** Events that the element around the canvas hears, like those of the wheel. */
    sendToHost: (type: string, event: object): Event => {
      const sent = Object.assign(new Event(type, { cancelable: true }), event);
      host.dispatchEvent(sent);
      return sent;
    },
    cursor: () => root.style.cursor,
  };
}

export interface TestElement {
  readonly style: { cssText: string; transform: string; display: string };
  readonly dataset: Record<string, string>;
  readonly children: TestElement[];
  readonly attributes: Map<string, string>;
  parent: TestElement | null;
  hidden: boolean;
  textContent: string;
  offsetWidth: number;
  /** How often it has been given the focus. */
  focused: number;
  /** Hear when an element within it gets the focus. */
  readonly focusListeners: ((event: { target: TestElement }) => void)[];
  /** How often it has been put somewhere. In a browser that takes the focus away. */
  placed: number;
}

/** Keeps order, attributes and styles like an element, so that no browser is needed. */
export function createTestElement(): { element: HTMLElement; seen: TestElement } {
  const create = (): TestElement => {
    const children: TestElement[] = [];
    const attributes = new Map<string, string>();
    const element: TestElement = {
      children,
      attributes,
      style: { cssText: '', transform: '', display: '' },
      dataset: {},
      parent: null,
      hidden: false,
      textContent: '',
      offsetWidth: 60,
      focused: 0,
      focusListeners: [],
      placed: 0,
    };
    const adopt = (child: TestElement, index: number): void => {
      detach(child);
      children.splice(index, 0, child);
      child.parent = element;
      child.placed += 1;
    };
    const siblingAfter = (): TestElement | null => {
      const around = element.parent?.children ?? [];
      return around[around.indexOf(element) + 1] ?? null;
    };
    Object.defineProperties(element, {
      firstElementChild: { get: () => children[0] ?? null },
      nextElementSibling: { get: siblingAfter },
      isConnected: { get: () => element.parent !== null },
    });
    return Object.assign(element, {
      ownerDocument: { createElement: create, createElementNS: create },
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      removeAttribute: (name: string) => attributes.delete(name),
      append: (...added: TestElement[]) => {
        for (const child of added) adopt(child, children.length);
      },
      prepend: (child: TestElement) => {
        adopt(child, 0);
      },
      insertBefore: (child: TestElement, next: TestElement | null) => {
        detach(child);
        adopt(child, next === null ? children.length : children.indexOf(next));
      },
      remove: () => {
        detach(element);
      },
      focus: () => {
        element.focused += 1;
        for (let around: TestElement | null = element; around !== null; around = around.parent) {
          for (const listener of around.focusListeners) listener({ target: element });
        }
      },
      addEventListener: (
        type: string,
        listener: (event: { target: TestElement }) => void,
      ): void => {
        if (type === 'focusin') element.focusListeners.push(listener);
      },
    });
  };
  const seen = create();
  return { element: seen as unknown as HTMLElement, seen };
}

function detach(element: TestElement): void {
  const around = element.parent?.children;
  around?.splice(around.indexOf(element), 1);
  element.parent = null;
}
