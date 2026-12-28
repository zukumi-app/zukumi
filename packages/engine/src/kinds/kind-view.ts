import type {
  Id,
  Language,
  ObjectKind,
  ObjectOf,
  PaperColor,
  PersonColor,
  Point,
  Rect,
} from '@zukumi/model';
import type { Size } from '../geometry.ts';
import type { TextBox } from '../text/index.ts';
import type { ColorName, DrawItem, LaidOutText, PathCommand } from './draw-item.ts';

/** Room for a text within its object, at scale 1. */
export interface TextPlace extends TextBox {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  /** Radians, clockwise around its upper left corner. Level if not given. */
  readonly turn?: number;
  readonly color: ColorName;
  /** Width up to which the box widens while someone writes, null if its width is fixed. */
  readonly growsTo: number | null;
}

/** The way of a connector over the board, empty for every other kind. */
export type Way = readonly PathCommand[];

/** Room a text takes with all of its lines, nothing while it is not laid out. */
export type SizeOf = (field: string) => Size;

/** What the board shows of a person. */
export interface Figure {
  /** The name to be read below the figure. */
  readonly label: string;
  /** What is to be read below the name, mostly nothing. */
  readonly remark: string;
  /** Null for somebody whose account is gone. */
  readonly color: PersonColor | null;
  readonly isHere: boolean;
}

/** What the texts need that follow from properties. */
export interface CaptionTools {
  readonly language: Language;
  /** Null as long as nobody knows them. */
  figureOf?: (person: Id) => Figure | null;
  /** Short, for the foot of an object. Null while nobody knows it. */
  personName: (account: Id) => string | null;
  /** Who is to be named on a note, null for nobody. */
  noteAuthor?: (note: Id, account: Id) => string | null;
}

export interface CaptionContext extends CaptionTools {
  /** How many topics a collapsed one hides, or how many notes lie in a stack. */
  readonly count: number;
}

/** What only the scene knows about an object. */
export interface Placement {
  readonly sizeOf: SizeOf;
  /** Also of kinds whose size follows from their content. */
  readonly width: number;
  readonly height: number;
  readonly way: Way;
  /** How much larger than usual titles are drawn, so that they can be read from afar. */
  readonly titleScale?: number;
}

/** What the place of a text can depend on besides its object. */
export type TextSurroundings = Pick<Placement, 'sizeOf' | 'titleScale'>;

export interface DrawContext {
  /** Also of kinds whose height follows from their content. */
  readonly height: number;
  readonly way: Way;
  readonly sizeOf: SizeOf;
  /** As in the placement. */
  readonly titleScale?: number;
  /** Null while the text is not laid out yet, or while a writing field shows it. */
  text: (field: string) => LaidOutText | null;
  /** Show all of the text, even if the object has to grow for it. */
  readonly expanded: boolean;
  /** Colours of the notes in a stack, from the top one down. */
  readonly papers?: readonly PaperColor[];
  /** Of the person an object stands for, or who takes care of it. */
  readonly figure?: Figure | null;
}

export interface HitPart {
  readonly type: 'body' | 'edge';
  /** The text a person means by this place, if the object has several. */
  readonly field?: string;
}

/**
 * How one kind of object looks and reacts. All coordinates are the object's own. Those of a
 * connector are the ones of the board, because it has no place of its own.
 */
export interface KindView<K extends ObjectKind> {
  draw: (object: ObjectOf<K>, context: DrawContext) => DrawItem[];
  /** Its width must not depend on other texts, only its place may. */
  textBox: (
    object: ObjectOf<K>,
    field: string,
    way: Way,
    surroundings: TextSurroundings,
  ) => TextPlace;
  hit: (
    object: ObjectOf<K>,
    point: Point,
    tolerance: number,
    placement: Placement,
  ) => HitPart | null;
  opacity: (object: ObjectOf<K>) => number;
  /** Size of an object that grows with its texts. It never hides any of them. */
  measure?: (object: ObjectOf<K>, sizeOf: SizeOf) => Size;
  /** Texts that follow from properties. They are laid out like fields with these names. */
  captions?: (object: ObjectOf<K>, context: CaptionContext) => Readonly<Record<string, string>>;
  /** Room around the size of the object that belongs to it, for example half of a wide line. */
  overhang?: (object: ObjectOf<K>) => number;
  /** Where the name of the person in charge stands, with the sign in front of it. */
  assigneePlace?: (object: ObjectOf<K>, name: LaidOutText, sizeOf: SizeOf) => Rect;
  /** How much is free below words that always stand at the lower edge. */
  roomBelowWords?: (object: ObjectOf<K>) => number;
  /** Around everything that is drawn, if that is more than the object itself. */
  extent?: (object: ObjectOf<K>, placement: Placement) => Rect;
}
