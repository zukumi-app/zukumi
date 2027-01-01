import {
  inkColors,
  recordOf,
  type Id,
  type Language,
  type Point,
  type RichText,
} from '@zukumi/model';
import type { TextFrame, WritingSession } from '../contract.ts';
import { placedAt } from '../geometry.ts';
import type { ColorName } from '../kinds/draw-item.ts';
import { inkWithin } from '../kinds/ink-name.ts';
import type { Palette } from '../render/palette.ts';
import type { PixelView } from '../render/text-atlas.ts';
import type { Scene } from '../scene/scene.ts';
import { linesHeight, onPixelGrid } from '../text/index.ts';

/** What the frame of a writing field depends on besides the text. */
export interface WritingSurroundings {
  readonly view: PixelView;
  readonly palette: Palette;
  readonly language: Language;
  /** How far the object is away from its place in the document. */
  readonly offsetOf: (object: Id) => Point;
}

/** One text that a field in the document shows instead of the canvas. */
export class Writing implements WritingSession {
  readonly object: Id;
  readonly field: string;
  readonly #scene: Scene;
  readonly #surroundings: () => WritingSurroundings;
  readonly #onStart: () => void;
  readonly #onEnd: () => void;
  readonly #listeners = new Set<(frame: TextFrame) => void>();
  #content: RichText;
  #frame: TextFrame | null = null;
  #isPlaced = false;
  #isWaiting: boolean;

  constructor(
    { object, field, content }: { object: Id; field: string; content: RichText },
    scene: Scene,
    surroundings: () => WritingSurroundings,
    {
      onStart,
      onEnd,
      isWaiting = false,
    }: {
      readonly onStart: () => void;
      readonly onEnd: () => void;
      readonly isWaiting?: boolean;
    },
  ) {
    this.object = object;
    this.field = field;
    this.#content = content;
    this.#scene = scene;
    this.#surroundings = surroundings;
    this.#onStart = onStart;
    this.#onEnd = onEnd;
    this.#isWaiting = isWaiting;
    this.#tellScene();
  }

  #tellScene(): void {
    this.#scene.setWriting({
      object: this.object,
      field: this.field,
      content: this.#content,
      isWaiting: this.#isWaiting,
    });
  }

  get frame(): TextFrame {
    this.#frame ??= this.#measure();
    return this.#frame;
  }

  get isPlaced(): boolean {
    this.#frame ??= this.#measure();
    return this.#isPlaced;
  }

  setContent(content: RichText): TextFrame {
    this.#content = content;
    this.#tellScene();
    this.#frame = this.#measure();
    return this.#frame;
  }

  onFrame(listener: (frame: TextFrame) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Nobody has typed yet. */
  get isWaiting(): boolean {
    return this.#isWaiting;
  }

  start(): void {
    if (!this.#isWaiting) return;
    this.#isWaiting = false;
    this.#tellScene();
    this.#onStart();
  }

  end(): void {
    this.#listeners.clear();
    this.#onEnd();
  }

  /** Follows the camera and the object, in the same frame as the canvas. */
  follow(): void {
    const next = this.#measure();
    if (this.#frame !== null && isSame(next, this.#frame)) return;
    this.#frame = next;
    for (const listener of this.#listeners) listener(next);
  }

  #measure(): TextFrame {
    const { view, palette, language, offsetOf } = this.#surroundings();
    const entry = this.#scene.get(this.object);
    const placed =
      entry === undefined ? null : this.#scene.placeText(entry.object, this.field, this.#content);
    // The object is gone or the font is not there yet. The field stays where it was.
    if (entry === undefined || placed === null) return this.#frame ?? emptyFrame(language);

    this.#isPlaced = true;
    const { place, laidOut } = placed;
    const layout = onPixelGrid(laidOut.layout, view.pixelRatio);
    const offset = offsetOf(this.object);
    const zoom = (view.scale / view.pixelRatio) * place.scale;
    const [a, b, c, d, x, y] = placedAt(entry.matrix, {
      x: place.x * place.scale,
      y: place.y * place.scale,
      turn: place.turn ?? 0,
    });
    const left = (x + offset.x) * view.scale + view.origin.x;
    const top = (y + offset.y) * view.scale + view.origin.y;
    return {
      matrix: [
        zoom * a,
        zoom * b,
        zoom * c,
        zoom * d,
        left / view.pixelRatio,
        top / view.pixelRatio,
      ],
      width: place.growsTo ?? place.width,
      height: place.height ?? linesHeight(layout),
      offsetTop: layout.offsetTop,
      isCode: place.isCode === true,
      fontSize: layout.fontSize,
      lineHeight: layout.lineHeight,
      ...(this.#scene.hidesCharacters(entry.object) ? INVISIBLE : visibleOn(place.color, palette)),
      language,
      lines: layout.lines,
      measuredWidth: Math.max(1, Math.ceil(layout.width)),
      overflows: layout.overflows,
    };
  }
}

const INVISIBLE = {
  color: 'transparent',
  inks: recordOf(inkColors, () => 'transparent'),
} as const;

function visibleOn(text: ColorName, palette: Palette): Pick<TextFrame, 'color' | 'inks'> {
  const inks = recordOf(inkColors, (color) => palette.css(inkWithin(text, color)));
  return { color: palette.css(text), inks };
}

function emptyFrame(language: Language): TextFrame {
  return {
    matrix: [1, 0, 0, 1, 0, 0],
    width: 1,
    height: 1,
    offsetTop: 0,
    isCode: false,
    fontSize: 16,
    lineHeight: 21,
    ...INVISIBLE,
    language,
    lines: [],
    measuredWidth: 1,
    overflows: false,
  };
}

const singleValues = [
  'width',
  'height',
  'offsetTop',
  'isCode',
  'fontSize',
  'lineHeight',
  'color',
  'language',
] as const satisfies readonly (keyof TextFrame)[];

function isSame(a: TextFrame, b: TextFrame): boolean {
  return (
    a.matrix.every((value, index) => value === b.matrix[index]) &&
    singleValues.every((name) => a[name] === b[name]) &&
    inkColors.every((color) => a.inks[color] === b.inks[color]) &&
    areSameLines(a.lines, b.lines)
  );
}

function areSameLines(lines: TextFrame['lines'], others: TextFrame['lines']): boolean {
  if (lines.length !== others.length) return false;
  return lines.every((line, index) => {
    const other = others[index];
    return (
      line.start === other?.start &&
      line.next === other.next &&
      line.paragraph === other.paragraph &&
      line.inset === other.inset &&
      line.height === other.height
    );
  });
}
