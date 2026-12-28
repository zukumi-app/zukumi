import { randomUUID } from 'node:crypto';
import {
  boardObjectSchema,
  emptyTextField,
  kinds,
  orderBetween,
  orderRun,
  type BoardObject,
  type Id,
  type ObjectKind,
  type PaperColor,
  type PropsByKind,
  type TextField,
} from '@zukumi/model';
import type { AgendaStep, RoundSettings } from '@zukumi/model/service';

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
type Texts = Readonly<Record<string, string>>;
type Cells = readonly (readonly (string | null)[])[];
type Step = Omit<AgendaStep, 'id' | 'brief' | 'tools'> & { readonly brief: string };

/** What holds the meeting together. Everything else is there to be worked with. */
const fixed = { locked: true, protected: true } as const;
const minute = 60_000;

/** Collects the objects and steps of one template. Texts are named by their key in the content. */
export class Layout {
  readonly objects: BoardObject[] = [];
  readonly steps: AgendaStep[] = [];
  readonly usedTexts = new Set<string>();

  private readonly texts: Texts;

  constructor(texts: Texts) {
    this.texts = texts;
  }

  frame(title: string, place: Place): Id {
    return this.add('frame', { ...place, ...fixed }, { text: title });
  }

  instruction(text: string, { x, y, width }: Omit<Place, 'height'>, parent: Id): Id {
    const props = { x, y, width, fontSize: 24, sizing: 'fixed', ...fixed, parent } as const;
    return this.add('text', props, { text });
  }

  /** Coloured area with a title, for notes that belong together. */
  panel(title: string, place: Place, fill: PaperColor, parent: Id): Id {
    const look = { fill, stroke: 'none', verticalAlign: 'top', fontSize: 24 } as const;
    return this.add('shape', { ...place, ...look, ...fixed, parent }, { text: title });
  }

  shape(
    text: string,
    place: Place,
    look: Partial<Pick<PropsByKind['shape'], 'variant' | 'fill'>>,
    parent: Id,
  ): Id {
    return this.add('shape', { ...place, ...look, parent }, { text });
  }

  note(text: string, { x, y }: Pick<Place, 'x' | 'y'>, color: PaperColor, parent: Id): Id {
    return this.add('note', { x, y, color, parent }, { text });
  }

  connector(start: Id, end: Id, parent: Id): Id {
    const { start: from, end: to } = kinds.connector.defaults();
    const ends = { start: { ...from, object: start }, end: { ...to, object: end } };
    return this.add('connector', { x: 0, y: 0, ...ends, parent }, {});
  }

  /** The first row and the first column name the others. `null` is an empty cell. */
  table(
    { x, y }: Pick<Place, 'x' | 'y'>,
    { width, height }: Pick<Place, 'width' | 'height'>,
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
      ...entries('rows', rows, { height }),
      ...entries('columns', columns, { width }),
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
      ...entries('lanes', lanes, { size }),
    } as const;
    return this.add('lanes', { x, y, ...props, ...fixed, parent }, Object.fromEntries(texts));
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
    const props = { x, y, height, ...entries('columns', all, { width }), parent };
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
  private add<K extends ObjectKind>(kind: K, props: Partial<PropsByKind[K]>, texts: Texts): Id {
    const id = randomUUID();
    const defaults = kinds[kind].defaults();
    const fields = Object.fromEntries([
      ...kinds[kind].textFields.map((field) => [field, emptyTextField(id)] as const),
      ...Object.entries(texts).map(
        ([field, key]) => [field, fieldWith(id, this.textOf(key))] as const,
      ),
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

  private textOf(key: string): string {
    const text = this.texts[key];
    if (text === undefined) throw new Error(`The template has no text called "${key}"`);
    this.usedTexts.add(key);
    return text;
  }
}

function fieldWith(id: Id, text: string): TextField {
  const paragraphs = text.split('\n').map((line) => ({
    type: 'paragraph' as const,
    content: [{ type: 'text' as const, text: line }],
  }));
  const [first, ...others] = paragraphs;
  if (first === undefined) return emptyTextField(id);
  return { generation: id, content: { type: 'doc', content: [first, ...others] }, state: '' };
}

function ranked(count: number): { readonly id: Id; readonly rank: string }[] {
  return orderRun(null, null, count).map((rank) => ({ id: randomUUID(), rank }));
}

function entries<T extends object>(
  collection: string,
  all: readonly { readonly id: Id; readonly rank: string }[],
  value: T,
): Record<string, T & { rank: string }> {
  return Object.fromEntries(all.map(({ id, rank }) => [`${collection}/${id}`, { ...value, rank }]));
}
