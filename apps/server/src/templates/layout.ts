import { randomUUID } from 'node:crypto';
import {
  boardObjectSchema,
  emptyTextField,
  kinds,
  mindmapTopic,
  orderBetween,
  orderRun,
  type BoardObject,
  type Id,
  type ObjectKind,
  type PaperColor,
  type PropsByKind,
  type Side,
  type TextField,
} from '@zukumi/model';
import type { AgendaStep, RoundSettings } from '@zukumi/model/service';

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export type Point = Pick<Place, 'x' | 'y'>;
export type Size = Pick<Place, 'width' | 'height'>;
type Texts = Readonly<Record<string, string>>;
/** Texts by their keys, one paragraph each. */
type Lines = readonly { readonly text: string; readonly isBold?: boolean }[];
type Branches = Readonly<Record<'left' | 'right', readonly (readonly [string, ...string[]])[]>>;
type Cells = readonly (readonly (string | null)[])[];
type Step = Omit<AgendaStep, 'id' | 'brief' | 'tools'> & { readonly brief: string };

const minute = 60_000;
/** Size of everything that is no heading. */
export const textSize = 26;
const topicRoom = mindmapTopic.regular;
const topicColors = ['petrol', 'green', 'amber', 'violet', 'brick', 'blue'] as const;

/** How a connector leads from one object to another. It finds the nearest sides by itself. */
export interface Way {
  readonly from?: Side;
  readonly to?: Side;
  /** Share of the way up to the caption, which is easiest to read away from corners. */
  readonly captionAt?: number;
}

const middles = {
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
} as const;

function anchorAt(side: Side | undefined): Point | null {
  return side === undefined ? null : middles[side];
}

/** The ends of a connector that is attached to nothing. */
function between(
  from: Point,
  to: Point,
): Pick<PropsByKind['connector'], 'x' | 'y' | 'start' | 'end'> {
  const free = { object: null, anchor: null };
  return {
    x: 0,
    y: 0,
    start: { ...free, x: from.x, y: from.y },
    end: { ...free, x: to.x, y: to.y },
  };
}

/** Collects the objects and steps of one template. Texts are named by their key in the content. */
export class Layout {
  readonly objects: BoardObject[] = [];
  readonly steps: AgendaStep[] = [];
  readonly usedTexts = new Set<string>();

  private readonly texts: Texts;

  constructor(texts: Texts) {
    this.texts = texts;
  }

  /** Whether the content has a text that may be missing. */
  has(key: string): boolean {
    return key in this.texts;
  }

  frame(title: string, place: Place): Id {
    return this.add('frame', place, { text: title });
  }

  /** What a frame asks for or explains. */
  words(
    text: string,
    { x, y, width }: Omit<Place, 'height'>,
    { fontSize, isBold = false }: { readonly fontSize: number; readonly isBold?: boolean },
    parent: Id,
  ): Id {
    const props = { x, y, width, fontSize, sizing: 'fixed', parent } as const;
    return this.add('text', props, { text: [{ text, isBold }] });
  }

  /** Coloured area with a title and maybe a hint, for notes that belong together. */
  area(title: string, place: Place, fill: PaperColor, parent: Id): Id {
    const look = { variant: 'rounded_rectangle', fill, stroke: 'none' } as const;
    const hint = `${title}_hint`;
    const lines = [{ text: title, isBold: true }, ...(this.has(hint) ? [{ text: hint }] : [])];
    const text = { fontSize: textSize, verticalAlign: 'top' } as const;
    const props = { ...place, ...look, ...text, parent } as const;
    return this.add('shape', props, { text: lines });
  }

  /** Part of a drawing, between two places. */
  line(from: Point, to: Point, parent: Id): Id {
    const look = { route: 'straight', endTip: 'none', strokeWidth: 4, color: 'grey' } as const;
    const props = { ...between(from, to), ...look, parent };
    return this.add('connector', props, {});
  }

  /** An arrow with its name along the line. */
  axis(text: string, from: Point, to: Point, parent: Id): Id {
    const props = {
      ...between(from, to),
      route: 'straight',
      textDirection: 'along',
      fontSize: textSize,
      color: 'grey',
      parent,
    } as const;
    return this.add('connector', props, { text });
  }

  shape(
    text: string | null,
    place: Place,
    look: Partial<Pick<PropsByKind['shape'], 'variant' | 'fill' | 'stroke' | 'rotation'>>,
    parent: Id,
  ): Id {
    const props = { fontSize: textSize, ...place, ...look, parent };
    return this.add('shape', props, text === null ? {} : { text });
  }

  note(
    text: string,
    { x, y }: Point,
    look: Pick<PropsByKind['note'], 'color' | 'format' | 'scale'> &
      Partial<Pick<PropsByKind['note'], 'fontSizeLimit'>>,
    parent: Id,
  ): Id {
    return this.add('note', { x, y, ...look, parent }, { text });
  }

  /** Part of a drawing that nobody works with. */
  scenery(
    place: Place,
    look: Partial<
      Pick<PropsByKind['shape'], 'variant' | 'fill' | 'stroke' | 'rotation' | 'opacity'>
    >,
    parent: Id,
  ): Id {
    return this.add('shape', { ...place, ...look, parent }, {});
  }

  /** Everybody takes their notes from it. */
  pad({ x, y }: Point, color: PaperColor, parent: Id): Id {
    return this.add('pad', { x, y, color, parent }, {});
  }

  connector(
    start: Id,
    end: Id,
    parent: Id,
    {
      isPlain = false,
      caption = null,
      way = {},
    }: {
      readonly isPlain?: boolean;
      readonly caption?: string | null;
      readonly way?: Way;
    } = {},
  ): Id {
    const { start: from, end: to, endTip, textPlace } = kinds.connector.defaults();
    const ends = {
      start: { ...from, object: start, anchor: anchorAt(way.from) },
      end: { ...to, object: end, anchor: anchorAt(way.to) },
    };
    const props = {
      x: 0,
      y: 0,
      ...ends,
      endTip: isPlain ? 'none' : endTip,
      fontSize: textSize,
      textPlace: { ...textPlace, at: way.captionAt ?? textPlace.at },
      parent,
    } as const;
    return this.add('connector', props, caption === null ? {} : { text: caption });
  }

  /** The first row and the first column name the others. `null` is an empty cell. */
  table(
    { x, y }: Pick<Place, 'x' | 'y'>,
    {
      widths,
      heights,
    }: { readonly widths: readonly number[]; readonly heights: readonly number[] },
    cells: Cells,
    parent: Id,
  ): Id {
    const rows = ranked(cells.length);
    const columns = ranked(cells[0]?.length ?? 0);
    const texts = cells.flatMap((row, rowIndex) =>
      row.flatMap((text, columnIndex) => {
        const field = `cell/${rows[rowIndex]?.id ?? ''}/${columns[columnIndex]?.id ?? ''}`;
        return text === null ? [] : [[field, text] as const];
      }),
    );
    const props = {
      ...entries('rows', rows, (index) => ({ height: heights[index] ?? 0 })),
      ...entries('columns', columns, (index) => ({ width: widths[index] ?? 0 })),
    };
    return this.add('table', { x, y, ...props, parent }, Object.fromEntries(texts));
  }

  /** Lanes from top to bottom, with their ids. */
  lanes(
    { x, y, width }: Omit<Place, 'height'>,
    size: number,
    titles: readonly string[],
    parent: Id,
  ): Id {
    const lanes = ranked(titles.length);
    const texts = titles.map((title, index) => [`title/${lanes[index]?.id ?? ''}`, title] as const);
    const props = {
      direction: 'rows',
      length: width,
      ...entries('lanes', lanes, () => ({ size })),
    } as const;
    return this.add('lanes', { x, y, ...props, parent }, Object.fromEntries(texts));
  }

  /** Cards hang in the column with the same place in the list. */
  kanban(
    { x, y, height }: Omit<Place, 'width'>,
    width: number,
    columns: readonly { readonly title: string; readonly cards: readonly string[] }[],
    parent: Id,
  ): Id {
    const all = ranked(columns.length);
    const titles = columns.map(
      ({ title }, index) => [`title/${all[index]?.id ?? ''}`, title] as const,
    );
    const props = { x, y, height, ...entries('columns', all, () => ({ width })), parent };
    const board = this.add('kanban', props, Object.fromEntries(titles));
    columns.forEach(({ cards }, index) => {
      const column = all[index]?.id ?? '';
      const ranks = orderRun(null, null, cards.length);
      cards.forEach((card, place) => {
        const slot = { column, rank: ranks[place] ?? '' };
        this.add('card', { x, y, slot, parent: board }, { text: card });
      });
    });
    return board;
  }

  /** The root stands in the middle, and everything else finds its place next to it. */
  mindmap(root: string, sides: Branches, { x, y, width, height }: Place, parent: Id): Id {
    const middle = { x: x + width / 2, y: y + height / 2, parent };
    const rootWidth = this.topicWidth(root);
    const corner = { x: middle.x - rootWidth / 2, y: middle.y - topicRoom.leastHeight / 2 };
    const props = { ...middle, ...corner, width: rootWidth };
    const id = this.add('mindmap_node', props, { text: root });
    const add = (text: string, branch: Id, look: Partial<PropsByKind['mindmap_node']>): Id => {
      const own = { ...middle, branch, width: this.topicWidth(text), ...look };
      return this.add('mindmap_node', own, { text });
    };
    for (const side of ['left', 'right'] as const) {
      const ranks = orderRun(null, null, sides[side].length);
      sides[side].forEach(([text, ...topics], index) => {
        const place = side === 'left' ? index : sides.left.length + index;
        const color = topicColors[place % topicColors.length] ?? 'ink';
        const branch = add(text, id, { side, color, rank: ranks[index] ?? '' });
        const below = orderRun(null, null, topics.length);
        topics.forEach((topic, row) => {
          add(topic, branch, { side, color, rank: below[row] ?? '' });
        });
      });
    }
    return id;
  }

  /** Boards measure topics while somebody writes in them. Until then this comes close. */
  private topicWidth(key: string): number {
    return Math.min(280, Math.max(topicRoom.leastText, Math.ceil(this.textOf(key).length * 15)));
  }

  step({ brief, ...step }: Step): void {
    this.steps.push({ ...step, id: randomUUID(), brief: this.textOf(brief), tools: null });
  }

  /** Everybody writes for themselves, then all notes of the frame appear at once. */
  hiddenStep(
    brief: string,
    frame: Id,
    minutes: number,
    names: 'shown' | 'anonymous' = 'shown',
  ): void {
    const settings: Omit<RoundSettings, 'durationMs' | 'center'> = {
      area: { type: 'frame', frame },
      names,
      others: names === 'anonymous' ? 'count' : 'sheets',
      look: names === 'anonymous' ? { format: 'normal', scale: 1, color: 'straw' } : null,
    };
    const activity: AgendaStep['activity'] = { type: 'hidden', settings };
    this.step({ brief, frame, durationMs: minutes * minute, activity });
  }

  openStep(brief: string, frame: Id, minutes: number): void {
    this.step({ brief, frame, durationMs: minutes * minute, activity: { type: 'open' } });
  }

  showStep(brief: string, frame: Id, minutes: number): void {
    this.step({ brief, frame, durationMs: minutes * minute, activity: { type: 'show' } });
  }

  voteStep(question: string, frame: Id, minutes: number): void {
    const rules = { perPerson: 3, perObject: 1, guestsMayVote: true };
    const settings = { question: this.textOf(question), ...rules };
    const activity = { type: 'vote', settings } as const;
    this.step({ brief: question, frame, durationMs: minutes * minute, activity });
  }

  /** Fails if the object is not valid. */
  private add<K extends ObjectKind>(
    kind: K,
    props: Partial<PropsByKind[K]>,
    texts: Readonly<Record<string, string | Lines>>,
  ): Id {
    const id = randomUUID();
    const defaults = kinds[kind].defaults();
    const fields = Object.fromEntries([
      ...kinds[kind].textFields.map((field) => [field, emptyTextField(id)] as const),
      ...Object.entries(texts).map(([field, lines]) => [field, this.fieldWith(id, lines)] as const),
    ]);
    // The place among the layers follows when the template is put on a board.
    const layer = { order: orderBetween(null, null) };
    const complete = { ...defaults, ...layer, ...props };
    this.objects.push(
      boardObjectSchema.parse({
        ...{ id, kind, props: complete, texts: fields },
        ...{ createdSeq: 0, changedSeqs: {} },
      }),
    );
    return id;
  }

  private fieldWith(id: Id, lines: string | Lines): TextField {
    const all: Lines = typeof lines === 'string' ? [{ text: lines }] : lines;
    const [first, ...others] = all.flatMap(({ text, isBold = false }) =>
      this.textOf(text)
        .split('\n')
        .map((line) => paragraph(line, isBold)),
    );
    if (first === undefined) return emptyTextField(id);
    return { generation: id, content: { type: 'doc', content: [first, ...others] }, state: '' };
  }

  /** Several places may share a text with a number in it: `week#2` is the second one. */
  private textOf(name: string): string {
    const [key = '', number = ''] = name.split('#');
    const text = this.texts[key];
    if (text === undefined) throw new Error(`The template has no text called "${key}"`);
    this.usedTexts.add(key);
    return text.replace('{number}', number);
  }
}

function paragraph(text: string, isBold: boolean): TextField['content']['content'][number] {
  const marks = isBold ? { marks: [{ type: 'bold' as const }] } : {};
  return { type: 'paragraph', content: [{ type: 'text', text, ...marks }] };
}

function ranked(count: number): { readonly id: Id; readonly rank: string }[] {
  return orderRun(null, null, count).map((rank) => ({ id: randomUUID(), rank }));
}

function entries<T extends object>(
  collection: string,
  all: readonly { readonly id: Id; readonly rank: string }[],
  valueAt: (index: number) => T,
): Record<string, T & { rank: string }> {
  return Object.fromEntries(
    all.map(({ id, rank }, index) => [`${collection}/${id}`, { ...valueAt(index), rank }]),
  );
}
