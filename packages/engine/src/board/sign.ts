import { createElement, createIcon, createSvg, type Icon } from './elements.ts';

type Attributes = Readonly<Record<string, string>>;

/** An element as far as signs over the board use it. */
export interface SignElement extends Pick<
  HTMLElement,
  | 'focus'
  | 'getAttribute'
  | 'isConnected'
  | 'offsetHeight'
  | 'offsetWidth'
  | 'remove'
  | 'removeAttribute'
> {
  readonly style: Pick<
    CSSStyleDeclaration,
    'cssText' | 'display' | 'fontSize' | 'transform' | 'width'
  >;
  readonly dataset: Record<string, string | undefined>;
  hidden: boolean | string;
  textContent: string;
  readonly setAttribute: (name: string, value: string) => void;
  readonly addEventListener: (
    type: 'click' | 'focusin',
    listener: (event: { readonly target: object | null }) => void,
  ) => void;
}

/** A line of a drawing. */
export interface DrawnLine extends Pick<SVGElement, 'remove'> {
  readonly style: Pick<CSSStyleDeclaration, 'stroke'>;
  readonly setAttribute: (name: string, value: string) => void;
}

/** An element that signs are built with. It creates what lies in it, so nobody else needs the page. */
export interface Sign {
  readonly element: SignElement;
  /** Creates an element that belongs here, but does not lie here before it is moved. */
  readonly createMovable: (style: string, attributes: Attributes) => MovableSign;
  readonly add: (style: string, attributes?: Attributes) => Sign;
  readonly addButton: () => Sign;
  /** Before everything else. */
  readonly addIcon: (icon: Icon, style: string) => void;
  /** Returns what adds a line to the drawing. */
  readonly addDrawing: (style: string, attributes: Attributes) => (style: string) => DrawnLine;
  readonly clear: () => void;
}

/** An element that can change its place among those around it. */
export interface MovableSign extends Sign {
  /** Behind all others if there are not that many. */
  readonly moveTo: (index: number) => void;
}

/** The signs in an element of the page. */
export function signOn(element: HTMLElement): Sign {
  const { ownerDocument: document } = element;
  const put = (child: HTMLElement): Sign => {
    element.append(child);
    return signOn(child);
  };
  return {
    element,
    createMovable: (style, attributes) => {
      const child = createElement(document, style, attributes);
      return {
        ...signOn(child),
        moveTo: (index) => {
          element.insertBefore(child, element.children[index] ?? null);
        },
      };
    },
    add: (style, attributes) => put(createElement(document, style, attributes)),
    addButton: () => {
      const button = document.createElement('button');
      button.type = 'button';
      return put(button);
    },
    addIcon: (icon, style) => {
      element.prepend(createIcon(document, icon, style));
    },
    addDrawing: (style, attributes) => {
      const drawing = createSvg(document, 'svg', style);
      for (const [name, value] of Object.entries(attributes)) drawing.setAttribute(name, value);
      element.append(drawing);
      return (lineStyle) => {
        const line = createSvg(document, 'path', lineStyle);
        drawing.append(line);
        return line;
      };
    },
    clear: () => {
      element.replaceChildren();
    },
  };
}
