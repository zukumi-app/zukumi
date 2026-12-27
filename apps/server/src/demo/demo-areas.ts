import { randomUUID } from 'node:crypto';
import {
  boardObjectSchema,
  emptyTextField,
  kinds,
  limits,
  orderRun,
  placeBeside,
  type AgendaStep,
  type BoardObject,
  type Id,
  type Language,
  type NewObject,
  type ObjectKind,
  type PropsByKind,
} from '@zukumi/model';
import { z } from 'zod';
import { readContent } from '../content.ts';
import { buildTemplate, type BuiltTemplate } from '../templates/build-template.ts';
import { Layout, type Place } from '../templates/layout.ts';

export const demoAreas = ['planning', 'process', 'workshop'] as const;
export type DemoArea = (typeof demoAreas)[number];

const noteSchema = z.strictObject({ by: z.string(), text: z.string().min(1) });
const contentSchema = z.strictObject({
  names: z.record(z.enum(demoAreas), z.string().min(1).max(limits.boardNameCharacters)),
  /** By the keys the board of the planning uses. */
  texts: z.record(z.string(), z.string().min(1)),
  /** By the area of the look back they belong to. Written by a demo person, given with their key. */
  notes: z.record(z.enum(['went_well', 'was_hard', 'try_next']), z.array(noteSchema)),
});
type Content = z.infer<typeof contentSchema>;

export interface DemoAreaBoard {
  readonly area: DemoArea;
  readonly name: string;
  /** From bottom to top. */
  readonly objects: readonly BoardObject[];
  readonly steps: readonly AgendaStep[];
}

/** One filled board for each part of the application the first demo board does not show. */
export function demoAreaBoards(
  language: Language,
  accountOf: (key: string) => Id,
): DemoAreaBoard[] {
  const content = contentSchema.parse(readContent(language, 'demo-areas'));
  const process = buildTemplate('process', language);
  const contents: Readonly<Record<DemoArea, Pick<BuiltTemplate, 'objects' | 'steps'>>> = {
    planning: { objects: planning(content), steps: [] },
    process: { objects: process.objects, steps: [] },
    workshop: workshop(content, language, accountOf),
  };
  return demoAreas.map((area) => {
    const { objects, steps } = contents[area];
    const nothing = { epoch: randomUUID(), seq: 0, objects: new Map() };
    return { area, name: content.names[area], objects: placeBeside(nothing, objects), steps };
  });
}

const gap = 20;
const start: Place = { x: 0, y: 0, width: 980, height: 620 };
const below: Place = { x: 0, y: 720, width: 980, height: 520 };
const beside: Place = { x: 1_080, y: 0, width: 1_000, height: 620 };
const last: Place = { x: 1_080, y: 720, width: 1_000, height: 520 };

/** Kanban board, table, mind map and a stack of notes, each in a frame. */
function planning({ texts }: Content): BoardObject[] {
  const layout = new Layout(texts);
  const tasks = layout.frame('tasks', start);
  layout.kanban(
    { x: start.x + 40, y: start.y + 80, height: 480 },
    280,
    [
      { title: 'todo', cards: ['card_mugs', 'card_poster'] },
      { title: 'doing', cards: ['card_lights'] },
      { title: 'finished', cards: ['card_yard'] },
    ],
    tasks,
  );
  const shopping = layout.frame('shopping', below);
  layout.table(
    { x: below.x + 40, y: below.y + 80 },
    { width: 300, height: 80 },
    [
      ['thing', 'amount', 'brings'],
      ['wood', 'wood_amount', 'wood_by'],
      ['punch', 'punch_amount', 'punch_by'],
      ['candles', 'candles_amount', 'candles_by'],
    ],
    shopping,
  );
  const textOf = textsBy(texts, layout.usedTexts);
  const program = layout.frame('program', beside);
  const later = layout.frame('later', last);
  const added = [...mindmap(textOf, program), ...stack(textOf, later)];
  const unused = Object.keys(texts).filter((key) => !layout.usedTexts.has(key));
  if (unused.length > 0) throw new Error(`Texts without a place: ${unused.join(', ')}`);
  // Nobody has to ask before trying something out here.
  return [...layout.objects, ...added].map((object) =>
    checked({
      ...object,
      props: { ...object.props, locked: false, protected: false },
    }),
  );
}

type TextOf = (key: string) => string;

function textsBy(texts: Content['texts'], used: Set<string>): TextOf {
  return (key) => {
    const text = texts[key];
    if (text === undefined) throw new Error(`The demo content has no text called "${key}"`);
    used.add(key);
    return text;
  };
}

function mindmap(textOf: TextOf, parent: Id): NewObject[] {
  const place = { x: beside.x + 420, y: beside.y + 280, parent };
  const root = created('mindmap_node', place, textOf('party'));
  const branches = [
    { text: 'music', side: 'right', color: 'petrol', topics: ['choir'] },
    { text: 'games', side: 'right', color: 'green', topics: ['sledges'] },
    { text: 'food', side: 'left', color: 'amber', topics: ['soup'] },
  ] as const;
  const ranks = orderRun(null, null, branches.length);
  const topics = branches.flatMap(({ text, side, color, topics: below }, index) => {
    const look = { ...place, side, color, rank: ranks[index] ?? '' };
    const branch = created('mindmap_node', { ...look, branch: root.id }, textOf(text));
    const further = below.map((topic) =>
      created('mindmap_node', { ...look, branch: branch.id }, textOf(topic)),
    );
    return [branch, ...further];
  });
  return [root, ...topics];
}

function stack(textOf: TextOf, parent: Id): NewObject[] {
  const place = { x: last.x + 40, y: last.y + 120 };
  const pile = created('stack', { ...place, parent });
  const ideas = ['idea_tent', 'idea_oven', 'idea_cinema'];
  const ranks = orderRun(null, null, ideas.length);
  const notes = ideas.map((idea, index) =>
    created('note', { ...place, parent: pile.id, rank: ranks[index] ?? null }, textOf(idea)),
  );
  const sticker = created('sticker', { x: place.x + 260, y: place.y, emoji: 'rocket', parent });
  return [pile, ...notes, sticker];
}

/** A prepared agenda, and what people have written in its first step. */
function workshop(
  { notes }: Content,
  language: Language,
  accountOf: (key: string) => Id,
): Pick<BuiltTemplate, 'objects' | 'steps'> {
  const { objects, steps } = buildTemplate('retrospective', language);
  const panels = objects.filter(({ kind }) => kind === 'shape');
  const written = Object.values(notes).flatMap((entries, index) => {
    const panel = panels[index];
    if (panel === undefined) throw new Error('The look back has fewer areas than the demo content');
    const { x, y, parent } = panel.props;
    return entries.map(({ by, text }, row) =>
      checked(
        created(
          'note',
          { x: x + gap, y: y + 80 + row * (200 + gap), parent, author: accountOf(by) },
          text,
        ),
      ),
    );
  });
  return { objects: [...objects, ...written], steps };
}

function created<K extends ObjectKind>(
  kind: K,
  props: Partial<PropsByKind[K]>,
  text?: string,
): NewObject {
  const id = randomUUID();
  const [order] = orderRun(null, null, 1);
  const paragraph = {
    type: 'paragraph' as const,
    content: [{ type: 'text' as const, text: text ?? '' }],
  };
  const field = { ...emptyTextField(id), content: { type: 'doc' as const, content: [paragraph] } };
  // Kind and properties belong together, which the compiler cannot follow here.
  return {
    id,
    kind,
    props: { ...kinds[kind].defaults(), order, ...props },
    texts: text === undefined ? {} : { text: field },
  } as NewObject;
}

function checked(object: NewObject): BoardObject {
  return boardObjectSchema.parse({ ...object, createdSeq: 0, changedSeqs: {} });
}
