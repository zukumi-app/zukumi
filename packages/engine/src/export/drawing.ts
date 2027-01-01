import type { BoardObject, DocumentView, Id, Language, Rect } from '@zukumi/model';
import { encloses, grow, union } from '../geometry.ts';
import type { DrawGroup } from '../kinds/draw-item.ts';
import type { CaptionTools } from '../kinds/kind-view.ts';
import { provideLaterParts } from '../later/index.ts';
import * as laterParts from '../later/parts.ts';
import { inReadingOrder } from '../scene/reading-order.ts';
import { Scene } from '../scene/scene.ts';
import type { SceneObject, TextTools } from '../scene/scene-object.ts';
import type { Face } from '../text/styled.ts';
import { LONGEST_WORK, Turns } from '../turns.ts';
import { clippedTo } from './clip.ts';
import { voteMark } from './vote-mark.ts';

export type ExportTarget =
  | { readonly type: 'board' }
  | { readonly type: 'frame'; readonly frame: Id }
  /** What this part of the board shows, and nothing of what lies beyond its edges. */
  | { readonly type: 'area'; readonly area: Rect }
  /** With everything that lies in the frames among them. */
  | { readonly type: 'selection'; readonly objects: readonly Id[] };

/** A part of the board, ready for every format. */
export interface Drawing {
  /** Of the frame, null for everything else. */
  readonly title: string | null;
  readonly view: Rect;
  /** From bottom to top. */
  readonly groups: readonly DrawGroup[];
  /** What people read or hear of it, in this order. Everything else only decorates. */
  readonly reading: readonly ReadingItem[];
  /** All objects in it, in the order in which people read them. */
  readonly order: readonly Id[];
}

export interface ReadingItem {
  readonly object: Id;
  readonly role: 'heading' | 'paragraph' | 'figure';
  /** Said in place of what is drawn, for objects without a text of their own. */
  readonly alternative: Alternative | null;
}

export interface VoteResult {
  /** The number as it stands at the object. */
  readonly text: string;
  readonly alternative: Alternative;
}

export interface Alternative {
  readonly text: string;
  readonly language: Language;
}

export interface DrawingTools extends CaptionTools {
  readonly text: TextTools;
  /** What people have decided by voting, by object. Only a vote that has ended may be in it. */
  readonly votes?: ReadonlyMap<Id, VoteResult>;
  /** Null for an object that only decorates. */
  describe: (object: BoardObject) => Alternative | null;
  onError: (error: unknown) => void;
}

interface VoteMark {
  readonly object: Id;
  readonly group: DrawGroup;
  readonly read: ReadingItem;
}

// An export knows every kind, whatever the board has loaded so far.
provideLaterParts(laterParts);

/** Free room around the objects, so that shadows and wide lines are not cut off. */
const MARGIN = 24;

/** Draws parts of a board the way it is now, apart from the canvas on the screen. */
export class BoardDrawing {
  readonly #scene: Scene;
  readonly #tools: DrawingTools;

  constructor(document: DocumentView, tools: DrawingTools) {
    this.#tools = tools;
    this.#scene = new Scene((error) => {
      tools.onError(error);
    });
    this.#scene.setCaptionTools(tools);
    this.#scene.setTextTools(tools.text);
    this.#scene.load(document);
  }

  /** Null if there is nothing to draw. */
  async draw(target: ExportTarget): Promise<Drawing | null> {
    const turns = new Turns();
    while (this.#scene.route(LONGEST_WORK)) await turns.pass();
    const frame = target.type === 'frame' ? this.#scene.get(target.frame) : undefined;
    const entries = this.#entriesOf(target, frame);
    const around = union(entries.map(({ extent }) => grow(extent, MARGIN)));
    if (around === null || (target.type === 'frame' && frame === undefined)) return null;
    const view = target.type === 'area' ? target.area : (frame?.rect ?? around);
    const groups = await this.#groupsOf(entries, { frame, view, turns });
    const marks = this.#marksOf(entries, view);
    const markOf = new Map(marks.map((mark) => [mark.object, mark.read]));
    const ordered = inReadingOrder(
      entries.map(({ object, rect }) => ({
        id: object.id,
        parent: object.props.parent,
        rect,
        object,
      })),
    ).map(({ object }) => object);
    const whole = entries.filter(({ extent }) => encloses(view, extent));
    const reading = this.#readingOf(ordered, groups, idsOf(whole)).flatMap(
      (item): ReadingItem[] => {
        const mark = markOf.get(item.object);
        return mark === undefined ? [item] : [item, mark];
      },
    );
    return {
      title: frame === undefined ? null : textOf(this.#scene.groupOf(frame)),
      view,
      groups: [...groups, ...marks.map(({ group }) => group)],
      reading,
      order: ordered.map(({ id }) => id),
    };
  }

  async #groupsOf(
    entries: readonly SceneObject[],
    {
      frame,
      view,
      turns,
    }: { readonly frame: SceneObject | undefined; readonly view: Rect; readonly turns: Turns },
  ): Promise<DrawGroup[]> {
    const groups: DrawGroup[] = [];
    const ids = idsOf(entries);
    for (const entry of entries) {
      this.#scene.layOut(entry);
      const group = this.#scene.groupAmong(entry, (id) => ids.has(id));
      const shown = entry === frame ? withoutText(group) : group;
      groups.push(clippedTo(view, shown, this.#tools.text.measure));
      if (turns.isOver) await turns.pass();
    }
    return groups;
  }

  /** The results of votes, each with the object it stands at. */
  #marksOf(entries: readonly SceneObject[], view: Rect): VoteMark[] {
    return entries.flatMap(({ object, rect }) => {
      const votes = this.#tools.votes?.get(object.id);
      if (votes === undefined) return [];
      const { alternative } = votes;
      const mark = voteMark({ object, rect }, votes.text, this.#tools.text);
      const group = clippedTo(view, mark, this.#tools.text.measure);
      if (textOf(group) === null) return [];
      return {
        object: object.id,
        group,
        read: { object: group.object, role: 'figure', alternative },
      };
    });
  }

  #entriesOf(target: ExportTarget, frame: SceneObject | undefined): readonly SceneObject[] {
    if (target.type === 'board') return this.#scene.layers;
    if (target.type === 'area') return this.#scene.within(target.area);
    if (target.type === 'frame') return frame === undefined ? [] : this.#scene.within(frame.rect);
    const chosen = new Set(target.objects);
    const isChosen = ({ id, props }: BoardObject): boolean => {
      if (chosen.has(id)) return true;
      const holder = props.parent === null ? undefined : this.#scene.get(props.parent)?.object;
      return holder !== undefined && isChosen(holder);
    };
    return this.#scene.layers.filter(({ object }) => isChosen(object));
  }

  #readingOf(
    objects: readonly BoardObject[],
    groups: readonly DrawGroup[],
    whole: ReadonlySet<Id>,
  ): ReadingItem[] {
    const textById = new Map(groups.map((group) => [group.object, textOf(group)]));
    return objects.flatMap((object): ReadingItem[] => {
      const { id } = object;
      if (textById.get(id) !== null) {
        const role = object.kind === 'frame' ? 'heading' : 'paragraph';
        return [{ object: id, role, alternative: null }];
      }
      const isTold = object.kind !== 'frame' && leadsOnlyTo(whole, object);
      const told = whole.has(id) ? object : withoutDescription(object);
      const alternative = isTold ? this.#tools.describe(told) : null;
      return alternative === null ? [] : [{ object: id, role: 'figure', alternative }];
    });
  }
}

/** Every picture that has to be loaded before the drawings can be shown. */
export function picturesIn(drawings: readonly Drawing[]): Id[] {
  const items = drawings.flatMap(({ groups }) => groups.flatMap((group) => group.items));
  return [...new Set(items.flatMap((item) => (item.type === 'image' ? item.media : [])))];
}

/** The faces that the texts need. Points and numbers of lists always use the regular one. */
export function facesIn(drawings: readonly Drawing[]): ReadonlySet<Face> {
  const items = drawings.flatMap(({ groups }) => groups.flatMap((group) => group.items));
  const looks = items.flatMap((item) =>
    item.type === 'text'
      ? item.text.layout.lines.flatMap(({ parts }) => parts.map(({ look }) => look.face))
      : [],
  );
  return new Set<Face>(['regular', ...looks]);
}

function idsOf(entries: readonly SceneObject[]): Set<Id> {
  return new Set(entries.map(({ object }) => object.id));
}

/** What people hear of a connector names both of its ends, also those that are not to be seen. */
function leadsOnlyTo(whole: ReadonlySet<Id>, object: BoardObject): boolean {
  if (object.kind !== 'connector') return true;
  const { start, end } = object.props;
  return [start, end].every((each) => each.object === null || whole.has(each.object));
}

/** Its author has described the whole picture, also what lies beyond the edge. */
function withoutDescription(object: BoardObject): BoardObject {
  if (object.kind !== 'image') return object;
  return { ...object, props: { ...object.props, alternative: '' } };
}

/** The characters to be seen, null if there are none. */
function textOf({ items }: DrawGroup): string | null {
  const text = items
    .flatMap((item) => (item.type === 'text' ? item.text.paragraphs : []))
    .join(' ')
    .trim();
  return text === '' ? null : text;
}

/** The title stands above its frame, so it would lie outside of the picture. */
function withoutText(group: DrawGroup): DrawGroup {
  return { ...group, items: group.items.filter(({ type }) => type !== 'text') };
}
