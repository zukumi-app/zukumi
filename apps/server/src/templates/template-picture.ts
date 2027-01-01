import {
  columnsOf,
  connectorEnds,
  fromTheLeft,
  kanbanColumnsOf,
  lanesOf,
  laneTitleRoom,
  objectRect,
  plainText,
  rowsOf,
  shapePath,
  type BoardObject,
  type Direction,
  type Id,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { TemplateOffer } from '@zukumi/model/service';

type Picture = TemplateOffer['picture'];
type KindOf<Kind extends BoardObject['kind']> = Extract<BoardObject, { readonly kind: Kind }>;
type Topic = KindOf<'mindmap_node'>;
type TopicPlace = readonly [topic: Topic, from: Point, to: Point];

interface WordsLook {
  readonly color: 'ink-soft' | 'note-meta';
  readonly fontSize: number;
  readonly isCentred?: boolean;
}

/** Too small to be read, so the picture shows bars in place of words. */
const bar = { letterWidth: 0.52, height: 0.42, lineHeight: 1.3 };
/** Boards arrange cards and topics themselves. Here they only have to be recognisable. */
const card = { top: 72, height: 108, step: 124 };
const topicSize = { width: 130, height: 14 };

/** Draws a frame with everything in it as a few paths, small enough to send many of them. */
export function pictureOf(
  objects: readonly BoardObject[],
  cover: Id,
  direction: Direction,
): Picture {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const frame = byId.get(cover);
  if (frame === undefined) throw new Error('There is no such frame');
  const { x, y, width, height } = objectRect(frame, (id) => byId.get(id));
  const drawing = new Drawing(byId, { x, y }, direction);
  const content = objects.filter((object) => isIn(object, cover, byId));
  for (const object of content) drawing.add(object);
  drawing.addTopics(content.filter((object) => object.kind === 'mindmap_node'));
  return { width, height, layers: drawing.layers };
}

function isIn(object: BoardObject, frame: Id, byId: ReadonlyMap<Id, BoardObject>): boolean {
  const { parent } = object.props;
  if (parent === null || parent === frame) return parent === frame;
  const holder = byId.get(parent);
  return holder !== undefined && isIn(holder, frame, byId);
}

class Drawing {
  readonly layers: Picture['layers'] = [];
  private readonly byId: ReadonlyMap<Id, BoardObject>;
  private readonly corner: Point;
  private readonly direction: Direction;

  constructor(byId: ReadonlyMap<Id, BoardObject>, corner: Point, direction: Direction) {
    this.byId = byId;
    this.corner = corner;
    this.direction = direction;
  }

  add(object: BoardObject): void {
    if (object.kind === 'text') this.addText(object);
    else if (object.kind === 'shape') this.addShape(object);
    else if (object.kind === 'note' || object.kind === 'pad') this.addNote(object);
    else if (object.kind === 'connector') this.addConnector(object);
    else if (object.kind === 'table') this.addTable(object);
    else if (object.kind === 'kanban') this.addKanban(object);
    else if (object.kind === 'lanes') this.addLanes(object);
  }

  addTopics(topics: readonly Topic[]): void {
    const root = topics.find(({ props }) => props.branch === null);
    if (root === undefined) return;
    const box = this.rectOf(root);
    const middle = { x: box.x + box.width / 2, y: box.y };
    for (const [topic, from, to] of topicPlaces(topics, root.id, middle)) {
      this.put(`line-${topic.props.color}`, `M${this.at(from)}L${this.at(to)}`, true);
      const x = to.x < from.x ? to.x - topicSize.width : to.x;
      this.put('ink-soft', this.box({ ...topicSize, x, y: to.y - topicSize.height / 2 }));
    }
    const wide = { x: middle.x - 130, y: middle.y - 45, width: 260, height: 90 };
    this.put('note-mint', this.box(wide));
    this.words(textOf(root), wide, { color: 'note-meta', fontSize: 40, isCentred: true });
  }

  private addText(object: KindOf<'text'>): void {
    const { fontSize } = object.props;
    const box = { ...this.rectOf(object), height: fontSize * bar.lineHeight };
    this.words(textOf(object), box, { color: 'ink-soft', fontSize });
  }

  private addShape(object: KindOf<'shape'>): void {
    const { fill, stroke, verticalAlign } = object.props;
    const { x, y, width, height } = this.rectOf(object);
    const path = this.outlineOf(object);
    if (fill !== 'none') this.put(`note-${fill}`, path);
    if (stroke !== 'none') this.put('line-grey', path, true);
    const inner = verticalAlign === 'top' ? { y: y + 20, height: fontRoom(28) } : { y, height };
    const look = { color: 'note-meta', fontSize: 28, isCentred: true } as const;
    this.words(textOf(object), { x: x + 24, width: width - 48, ...inner }, look);
  }

  private addNote(object: KindOf<'note'> | KindOf<'pad'>): void {
    const rect = this.rectOf(object);
    const below = { ...rect, x: rect.x + 14, y: rect.y + 14 };
    if (object.kind === 'pad') this.put('note-meta', this.box(below));
    this.put(`note-${object.props.color}`, this.box(rect));
    const inner = { ...rect, x: rect.x + 20, width: rect.width - 40 };
    this.words(textOf(object), inner, { color: 'note-meta', fontSize: 26, isCentred: true });
  }

  private addConnector(object: KindOf<'connector'>): void {
    const { start, end } = connectorEnds(object, (id) => this.byId.get(id));
    this.put('line-grey', `M${this.at(start)}L${this.at(end)}`, true);
  }

  private addTable(object: KindOf<'table'>): void {
    const rect = this.rectOf(object);
    const columns = fromTheLeft(columnsOf(object.props), this.direction);
    let lines = this.box(rect);
    this.put('surface', lines);
    let { y } = rect;
    for (const row of rowsOf(object.props)) {
      const { height } = row.value;
      let { x } = rect;
      for (const { id, value } of columns) {
        const cell = { x: x + 14, y, width: value.width - 28, height };
        const text = textOf(object, `cell/${row.id}/${id}`);
        this.words(text, cell, { color: 'ink-soft', fontSize: 26 });
        x += value.width;
      }
      y += height;
      lines += `M${this.at({ x: rect.x, y })}h${round(rect.width)}`;
    }
    let { x } = rect;
    for (const { value } of columns) {
      x += value.width;
      lines += `M${this.at({ x, y: rect.y })}v${round(rect.height)}`;
    }
    this.put('frame-line', lines, true);
  }

  private addKanban(object: KindOf<'kanban'>): void {
    const rect = this.rectOf(object);
    const columns = fromTheLeft(kanbanColumnsOf(object.props), this.direction);
    const step = rect.width / columns.length;
    columns.forEach(({ id }, index) => {
      const column = { ...rect, x: rect.x + index * step + 8, width: step - 16 };
      this.put('surface', this.box(column));
      this.put('frame-line', this.box(column), true);
      const title = { ...column, x: column.x + 20, y: column.y + 16, height: 40 };
      this.words(textOf(object, `title/${id}`), title, { color: 'ink-soft', fontSize: 30 });
      this.addCards(object.id, id, column);
    });
  }

  private addCards(board: Id, column: Id, area: Rect): void {
    const cards = [...this.byId.values()].filter(
      ({ kind, props }) =>
        kind === 'card' &&
        props.parent === board &&
        'slot' in props &&
        props.slot?.column === column,
    );
    cards.forEach((each, row) => {
      const y = area.y + card.top + row * card.step;
      const place = { x: area.x + 16, y, width: area.width - 32, height: card.height };
      this.put('note-white', this.box(place));
      this.put('frame-line', this.box(place), true);
      const inner = { ...place, x: place.x + 16, width: place.width - 32 };
      this.words(textOf(each), inner, { color: 'note-meta', fontSize: 26 });
    });
  }

  private addLanes(object: KindOf<'lanes'>): void {
    const rect = this.rectOf(object);
    const room = laneTitleRoom[object.props.density].rows;
    let lines = this.box(rect);
    this.put('surface', lines);
    let { y } = rect;
    for (const { id, value } of lanesOf(object.props)) {
      const title = { x: rect.x + 16, y, width: room - 32, height: value.size };
      this.words(textOf(object, `title/${id}`), title, { color: 'ink-soft', fontSize: 28 });
      y += value.size;
      lines += `M${this.at({ x: rect.x, y })}h${round(rect.width)}`;
    }
    const start = { x: rect.x + room, y: rect.y };
    this.put('frame-line', `${lines}M${this.at(start)}v${round(rect.height)}`, true);
  }

  /** One bar for each line the words would take. */
  private words(text: string, box: Rect, { color, fontSize, isCentred = false }: WordsLook): void {
    if (text === '') return;
    const wanted = text.length * fontSize * bar.letterWidth;
    const step = fontRoom(fontSize);
    const room = Math.max(1, Math.floor(box.height / step));
    const count = Math.min(Math.ceil(wanted / box.width), room);
    const height = fontSize * bar.height;
    const top = box.y + (box.height - count * step + step - height) / 2;
    const bars = Array.from({ length: count }, (_, line) => {
      const rest = wanted - line * box.width;
      const width = Math.min(box.width, Math.max(fontSize * 2, rest));
      const x = isCentred ? box.x + (box.width - width) / 2 : box.x;
      return this.box({ x, y: top + line * step, width, height });
    });
    this.put(color, bars.join(''));
  }

  private outlineOf(object: KindOf<'shape'>): string {
    const { variant, rotation } = object.props;
    const { x, y, width, height } = this.rectOf(object);
    const isTurned = rotation === 180;
    const placed = (value: number, size: number, start: number): string =>
      round(start + (isTurned ? size - value : value));
    return shapePath(variant, width, height)
      .map(([letter, ...numbers]) => {
        const places = numbers.map((value, index) =>
          index % 2 === 0
            ? placed(value, width, x - this.corner.x)
            : placed(value, height, y - this.corner.y),
        );
        return letter + places.join(' ');
      })
      .join('');
  }

  private rectOf(object: BoardObject): Rect {
    return objectRect(object, (id) => this.byId.get(id));
  }

  private box(rect: Rect): string {
    const [width, height] = [round(rect.width), round(rect.height)];
    return `M${this.at(rect)}h${width}v${height}h-${width}z`;
  }

  private at({ x, y }: Point): string {
    return `${round(x - this.corner.x)} ${round(y - this.corner.y)}`;
  }

  /** What follows in the same colour joins the path before it. */
  private put(color: string, path: string, isLine = false): void {
    const last = this.layers.at(-1);
    if (last?.color === color && last.isLine === isLine) last.path += path;
    else this.layers.push({ color, isLine, path });
  }
}

/** Branches on both sides of the root, each with its topics further out. */
function topicPlaces(topics: readonly Topic[], root: Id, middle: Point): TopicPlace[] {
  const below = (parent: Id): Topic[] => topics.filter(({ props }) => props.branch === parent);
  return (['left', 'right'] as const).flatMap((side) => {
    const outwards = side === 'left' ? -1 : 1;
    const branches = below(root).filter(({ props }) => props.side === side);
    return spread(branches, middle, { x: outwards * 280, y: 200 }).flatMap((place) => {
      const [branch, , to] = place;
      const from = { ...to, x: to.x + outwards * (topicSize.width + 10) };
      return [place, ...spread(below(branch.id), from, { x: outwards * 90, y: 90 })];
    });
  });
}

function spread(topics: readonly Topic[], from: Point, step: Point): TopicPlace[] {
  const first = from.y - ((topics.length - 1) / 2) * step.y;
  return topics.map((topic, index) => [
    topic,
    from,
    { x: from.x + step.x, y: first + index * step.y },
  ]);
}

function textOf({ texts }: BoardObject, field = 'text'): string {
  const content = texts[field]?.content;
  return content === undefined ? '' : plainText(content).trim();
}

function fontRoom(fontSize: number): number {
  return fontSize * bar.lineHeight;
}

function round(value: number): string {
  return String(Math.round(value));
}
