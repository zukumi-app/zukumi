import type { Sign, SignElement } from '../sign.ts';

type Listen = Parameters<SignElement['addEventListener']>[1];

/** Keeps order, attributes and styles like an element, so that no browser is needed. */
export class TestElement implements SignElement {
  readonly children: TestElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = {
    ...{ cssText: '', display: '', fontSize: '', stroke: '', transform: '', width: '' },
  };
  parent: TestElement | null = null;
  hidden = false;
  textContent = '';
  offsetWidth = 60;
  offsetHeight = 20;
  /** How often it has been given the focus. */
  focused = 0;
  /** How often it has been put somewhere. In a browser that takes the focus away. */
  placed = 0;
  readonly #listeners: { readonly type: string; readonly listener: Listen }[] = [];

  constructor(style = '', attributes: Readonly<Record<string, string>> = {}) {
    this.style.cssText = style;
    for (const [name, value] of Object.entries(attributes)) this.setAttribute(name, value);
  }

  get isConnected(): boolean {
    return this.parent !== null;
  }

  put(child: TestElement, index: number): void {
    const next = this.children[index];
    child.remove();
    const at = next === undefined ? this.children.length : this.children.indexOf(next);
    this.children.splice(at, 0, child);
    child.parent = this;
    child.placed += 1;
  }

  remove(): void {
    const around = this.parent?.children;
    around?.splice(around.indexOf(this), 1);
    this.parent = null;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  focus(): void {
    this.focused += 1;
    this.#tell('focusin', this);
  }

  addEventListener(type: string, listener: Listen): void {
    this.#listeners.push({ type, listener });
  }

  dispatchEvent({ type }: Event): void {
    this.#tell(type, this);
  }

  /** Whatever lies around the element hears of it as well. */
  #tell(type: string, target: TestElement): void {
    for (const known of this.#listeners) if (known.type === type) known.listener({ target });
    if (this.parent !== null) this.parent.#tell(type, target);
  }
}

/** Builds signs in an element of a test. */
export function signOf(element: TestElement): Sign {
  const add = (style = '', attributes?: Readonly<Record<string, string>>): TestElement => {
    const child = new TestElement(style, attributes);
    element.put(child, element.children.length);
    return child;
  };
  return {
    element,
    createMovable: (style, attributes) => {
      const child = new TestElement(style, attributes);
      return {
        ...signOf(child),
        moveTo: (index) => {
          element.put(child, index);
        },
      };
    },
    add: (style, attributes) => signOf(add(style, attributes)),
    addButton: () => signOf(add()),
    addIcon: (_icon, style) => {
      element.put(new TestElement(style), 0);
    },
    addDrawing: (style, attributes) => {
      const drawing = add(style, attributes);
      return (lineStyle) => {
        const line = new TestElement(lineStyle);
        drawing.put(line, drawing.children.length);
        return line;
      };
    },
    clear: () => {
      for (const child of [...element.children]) child.remove();
    },
  };
}

/** A sign, and the element that a test looks at. */
export function createTestSign(): { sign: Sign; seen: TestElement } {
  const seen = new TestElement();
  return { sign: signOf(seen), seen };
}
